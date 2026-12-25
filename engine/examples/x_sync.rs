//! One manual X-only smoke test using an empty temporary database and no scheduler.
use anyhow::{anyhow, ensure, Result};
use serde_json::{json, Value};
use starwatch_engine::{Config, Engine};
use std::sync::Arc;

fn main() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let engine = Engine::open(Config {
        dir: dir.path().to_owned(),
        legacy: None,
        offline: false,
        host: Arc::new(|op, _| match op {
            "event" => Ok(Value::Null),
            _ => Err(anyhow!("External actions disabled")),
        }),
    })?;
    let rt = tokio::runtime::Runtime::new()?;
    let call = |op: &str, args| {
        rt.block_on(engine.request(op.into(), args))
            .map_err(|e| anyhow!(e))
    };
    call("configure", json!([{"prefs":{
        "interval":0, "morning":false, "weekly":false, "breaking":false,
        "autoTranslate":false, "codexAutoTranslate":false, "codexDaily":false,
        "channels":{"desktop":false,"wecom":false,"server":false}
    }}]))?;
    let snapshot = call("snapshot", json!([]))?;
    let sources = snapshot["sources"].as_array().ok_or_else(|| anyhow!("No sources"))?;
    for s in sources.iter().filter(|s| s["group"] != "twitter") {
        call("source", json!(["toggle", {"id":s["id"],"enabled":false}]))?;
    }
    let progress = call("refresh", json!([]))?;
    let after = call("snapshot", json!([]))?;
    ensure!(after["deliveries"].as_array().is_some_and(Vec::is_empty));
    for s in after["sources"].as_array().unwrap().iter().filter(|s| s["enabled"] == true) {
        println!("{} posts={} partial={} error={}", s["id"], s["count"], s["xPartial"], s["error"]);
    }
    println!("{progress}");
    ensure!(progress["added"].as_u64().unwrap_or(0) > 0, "No verified X posts");
    Ok(())
}
