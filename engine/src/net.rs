use super::string;
use anyhow::{anyhow, bail, ensure, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use reqwest::{
    dns::{Addrs, Name, Resolve, Resolving},
    Client,
};
use serde_json::{json, Value};
use std::{net::IpAddr, sync::Arc, time::Duration};
use url::Url;

struct Public;
fn routable(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(v.is_private()
                || v.is_loopback()
                || v.is_link_local()
                || v.is_documentation()
                || a == 0
                || a >= 224
                || a == 100 && (64..=127).contains(&b)
                || a == 192 && b == 0 && c == 0)
        }
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            (0x2000..0x4000).contains(&a)
                && a != 0x2002
                && !(a == 0x2001 && matches!(b, 0 | 0xdb8 | 0x10))
        }
    }
}
impl Resolve for Public {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let addresses = tokio::net::lookup_host((name.as_str(), 0))
                .await?
                .filter(|a| routable(a.ip()))
                .collect::<Vec<_>>();
            if addresses.is_empty() {
                return Err("未找到公开地址".into());
            }
            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}
// Only these fixed HTTPS destinations use the Windows proxy. In particular,
// arbitrary feed URLs and redirects must still go through Public above.
fn x_destination(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && matches!(
            url.domain(),
            Some("x.com" | "api.x.com" | "publish.x.com" | "shitter.privacy2026.st")
        )
}

fn https_proxy(server: &str) -> Option<Url> {
    let value = if server.contains('=') {
        server.split(';').find_map(|entry| {
            let (key, value) = entry.split_once('=')?;
            key.trim().eq_ignore_ascii_case("https").then_some(value)
        })?
    } else {
        server
    };
    let value = value.trim();
    let mut proxy = if value.contains("://") {
        Url::parse(value).ok()?
    } else {
        Url::parse(&format!("http://{value}")).ok()?
    };
    if !matches!(proxy.scheme(), "http" | "https")
        || !proxy.has_host()
        || !proxy.username().is_empty()
        || proxy.password().is_some()
        || proxy.path() != "/"
        || proxy.query().is_some()
        || proxy.fragment().is_some()
    {
        return None;
    }
    // The public target resolver deliberately rejects loopback hostnames.
    if proxy.domain() == Some("localhost") {
        proxy.set_host(Some("127.0.0.1")).ok()?;
    }
    Some(proxy)
}

fn windows_x_proxy() -> Option<reqwest::Proxy> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let settings = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings")
        .ok()?;
    if settings.get_value::<u32, _>("ProxyEnable").ok()? != 1 {
        return None;
    }
    let server: String = settings.get_value("ProxyServer").ok()?;
    let proxy = https_proxy(&server)?;
    let exceptions: String = settings.get_value("ProxyOverride").unwrap_or_default();
    let bypass = exceptions
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("<local>"))
        .map(|s| s.strip_prefix("*.").unwrap_or(s))
        .collect::<Vec<_>>()
        .join(",");
    Some(
        reqwest::Proxy::custom(move |url| x_destination(url).then(|| proxy.clone()))
            .no_proxy(reqwest::NoProxy::from_string(&bypass)),
    )
}

pub fn client() -> Result<Client> {
    let mut builder = Client::builder()
        .https_only(true)
        .no_proxy()
        .dns_resolver(Arc::new(Public))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Starwatch/3.0 (RSS Reader; Windows)")
        .pool_idle_timeout(Duration::from_secs(55));
    if let Some(proxy) = windows_x_proxy() {
        builder = builder.proxy(proxy);
    }
    Ok(builder.build()?)
}
pub fn public_url(url: &Url) -> Result<()> {
    let host = url.domain().unwrap_or("").trim_end_matches('.');
    ensure!(
        url.scheme() == "https"
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && url.as_str().len() <= 4096
            && host.contains('.')
            && !matches!(
                host.rsplit('.').next(),
                Some(
                    "local"
                        | "localhost"
                        | "home"
                        | "internal"
                        | "test"
                        | "lan"
                        | "invalid"
                        | "onion"
                        | "localdomain"
                )
            ),
        "仅支持公开 HTTPS 地址"
    );
    Ok(())
}
// A reset before the response headers used to be reported as a certificate
// failure. Only classify explicit transport interruptions as retryable.
fn interrupted(mut error: &(dyn std::error::Error + 'static)) -> bool {
    use std::io::{Error, ErrorKind};
    loop {
        if let Some(io) = error.downcast_ref::<Error>() {
            return matches!(
                io.kind(),
                ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted | ErrorKind::BrokenPipe
            );
        }
        match error.source() {
            Some(cause) => error = cause,
            None => return false,
        }
    }
}

pub async fn request(client: Client, p: Value) -> Result<Value> {
    let timeout = p["timeout"].as_u64().unwrap_or(15500).min(120000);
    tokio::time::timeout(Duration::from_millis(timeout), download(client, p))
        .await
        .map_err(|_| anyhow!("请求超时"))?
}
async fn download(client: Client, p: Value) -> Result<Value> {
    let mut url = Url::parse(string(&p["url"])?)?;
    let limit = p["cap"].as_u64().unwrap_or(4000000).min(20000000) as usize;
    let mut remaining = p["redirects"].as_u64().unwrap_or(3).min(4);
    let body = p["body"].as_str();
    let mut headers = p["headers"].as_object();
    loop {
        public_url(&url)?;
        let mut req = if let Some(b) = body {
            client.post(url.clone()).body(b.to_owned())
        } else {
            client.get(url.clone())
        };
        if let Some(fields) = headers {
            for (k, v) in fields {
                if let Some(value) = v.as_str() {
                    req = req.header(k, value)
                }
            }
        }
        let mut res = req.send().await.map_err(|e| {
            anyhow!(if e.is_timeout() {
                "请求超时"
            } else if x_destination(&url) && interrupted(&e) {
                "数据接收中断"
            } else {
                "网络连接失败，请检查网络或证书"
            })
        })?;
        let code = res.status().as_u16();
        if res.status().is_redirection() && code != 304 {
            ensure!(remaining > 0 && body.is_none(), "重定向被拒绝");
            let dest = url.join(
                res.headers()
                    .get("location")
                    .ok_or_else(|| anyhow!("缺少重定向地址"))?
                    .to_str()?,
            )?;
            if dest.origin() != url.origin() {
                headers = None
            }
            url = dest;
            remaining -= 1;
            continue;
        }
        if code != 304 && !res.status().is_success() {
            let reason = match code {
                429 => "请求过于频繁",
                401 | 403 => "访问被拒绝",
                404 => "地址不存在",
                _ => "服务暂时不可用",
            };
            bail!("HTTP {code} · {reason}")
        }
        let mut bytes = vec![];
        while let Some(chunk) = res.chunk().await.map_err(|_| anyhow!("数据接收中断"))? {
            ensure!(bytes.len() + chunk.len() <= limit, "响应内容过大");
            bytes.extend_from_slice(&chunk);
        }
        let header = |k: &str, n| {
            res.headers()
                .get(k)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .chars()
                .take(n)
                .collect::<String>()
        };
        return Ok(
            json!({"code":code,"url":url.as_str(),"data":B64.encode(bytes),"mime":header("content-type",256),"etag":header("etag",256),"modified":header("last-modified",100)}),
        );
    }
}

pub fn picture(p: Value) -> Result<Value> {
    let raw = B64.decode(string(&p[0]["__b64"])?)?;
    let max_width = p[1].as_u64().unwrap_or(480).clamp(80, 2400) as u32;
    let reader =
        || image::ImageReader::new(std::io::Cursor::new(raw.as_slice())).with_guessed_format();
    let (w, h) = reader()?.into_dimensions()?;
    let (x, y) = if max_width > 480 { (12, 12) } else { (5, 3) };
    ensure!(
        w >= 80 && h >= 48 && (w as u64) * (h as u64) <= 20000000 && w <= x * h && h <= y * w,
        "图片比例不合适"
    );
    let mut data = reader()?.decode()?;
    if w > max_width {
        data = data.resize(max_width, h, image::imageops::FilterType::Triangle)
    }
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(
        &mut out,
        if max_width > 480 { 90 } else { 84 },
    )
    .encode_image(&data.to_rgb8())?;
    Ok(Value::String(B64.encode(out)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retry_only_interrupted_transport() {
        use std::io::{Error, ErrorKind};
        assert!(interrupted(&Error::from(ErrorKind::ConnectionReset)));
        assert!(interrupted(&Error::from(ErrorKind::ConnectionAborted)));
        assert!(!interrupted(&Error::from(ErrorKind::PermissionDenied)));
        assert!(!interrupted(&Error::from(ErrorKind::InvalidData)));
    }
    #[test]
    fn windows_x_proxy_scope() {
        for host in ["x.com", "publish.x.com", "api.x.com", "shitter.privacy2026.st"] {
            assert!(x_destination(&Url::parse(&format!("https://{host}/")).unwrap()));
        }
        for url in [
            "http://x.com", "https://x.com:444", "https://x.com.example.org",
            "https://example.org/?x.com", "https://example.org", "https://127.0.0.1",
        ] {
            assert!(!x_destination(&Url::parse(url).unwrap()));
        }
        let expected = Url::parse("http://127.0.0.1:7890/").unwrap();
        for value in [
            "127.0.0.1:7890", "http://localhost:7890", "http=host:80; HTTPS=127.0.0.1:7890",
        ] {
            assert_eq!(https_proxy(value).as_ref(), Some(&expected));
        }
        for value in ["", "http=host:80", "socks=host:1080", "user:pass@host:80", "host:99999"] {
            assert!(https_proxy(value).is_none());
        }
    }
    #[test]
    fn private_destinations() {
        for invalid in [
            "http://example.org",
            "https://127.0.0.1",
            "https://[::1]",
            "https://username@example.com",
            "https://example.com:8080",
            "https://foo.internal",
        ] {
            assert!(public_url(&Url::parse(invalid).unwrap()).is_err())
        }
        for ip in [
            "127.0.0.1",
            "10.5.0.1",
            "::1",
            "::ffff:127.0.0.1",
            "192.168.1.1",
            "169.254.169.254",
        ] {
            assert!(!routable(ip.parse().unwrap()))
        }
        assert!(routable("198.18.1.1".parse().unwrap()));
    }
}
