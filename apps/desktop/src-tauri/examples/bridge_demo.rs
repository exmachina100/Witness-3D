//! The Blender bridge without a window, for testing the add-on: serves the real model on the port
//! given (default 8981) and takes lines on stdin. `fillet <mm>` rounds every edge of body 1 and
//! tells Live Link; `outline <json>` sets the document name and groups as the app does and tells
//! Live Link; `quit` stops. Outbox uploads come in as plain-mesh bodies (the app's UI turns SubD
//! cages into NURBS with PolySplines; this demo has no UI, so cages come in faceted too). Run: cargo run --example bridge_demo -p w3d-desktop -- 8981

use std::io::BufRead;
use std::sync::Arc;

use w3d_desktop::{api, bridge::Bridge};

fn main() {
    let port = std::env::args()
        .nth(1)
        .and_then(|p| p.parse().ok())
        .unwrap_or(w3d_desktop::bridge::PORT);
    let model = Arc::new(api::start_enclosure());
    let m = model.clone();
    let bridge = Bridge::start(port, Arc::new(move || api::scene(&m))).expect("port in use");
    bridge.on_refacet(api::bridge_refacet(model.clone()));
    let (mo, b) = (model.clone(), bridge.clone());
    bridge.on_put(Arc::new(move |request, put| {
        let items: Vec<_> = put["items"].as_array().cloned().unwrap_or_default();
        let req = api::OutboxRequest {
            items: items
                .iter()
                .map(|it| api::OutboxItem { mesh: Some(polyhedron(it)), replace: it["existing_id"].as_u64().map(|v| v as u32), ..Default::default() })
                .collect(),
        };
        let result = match api::commit_outbox(&mo, req) {
            Ok(r) => serde_json::json!({
                "items": items.iter().zip(r.ids.iter().zip(&r.errors)).map(|(it, (id, e))| serde_json::json!({ "blender_id": it["blender_id"], "id": id, "error": e })).collect::<Vec<_>>(),
                "groups": [],
            }),
            Err(e) => serde_json::json!({ "items": items.iter().map(|it| serde_json::json!({ "blender_id": it["blender_id"], "error": e.message })).collect::<Vec<_>>(), "groups": [] }),
        };
        b.put_done(request, result);
        b.changed();
        println!("put {}", items.len());
    }));
    println!("listening {}", bridge.addr);
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        let mut words = line.split_whitespace();
        match words.next() {
            Some("fillet") => {
                let size: f64 = words.next().and_then(|s| s.parse().ok()).unwrap_or(4.0);
                let n = api::scene(&model).unwrap()[0].edges.len() as u32;
                let req = serde_json::from_value(serde_json::json!({ "body": 1, "edges": (0..n).collect::<Vec<_>>(), "size": size, "kind": "fillet" })).unwrap();
                match api::commit_blend(&model, req) {
                    Ok(_) => {
                        bridge.changed();
                        println!("ok")
                    }
                    Err(e) => println!("error {}", e.message),
                }
            }
            Some("outline") => {
                let json = line.trim_start().trim_start_matches("outline").trim();
                match serde_json::from_str(json) {
                    Ok(v) => {
                        bridge.set_outline(v);
                        bridge.changed();
                        println!("ok")
                    }
                    Err(e) => println!("error {e}"),
                }
            }
            Some("status") => println!("{:?}", bridge.status()),
            Some("quit") | None => break,
            _ => println!("error unknown"),
        }
    }
}

/// An uploaded object's mesh as Kernel::polyhedron numbers, Blender's z-up turned to the model's y-up.
fn polyhedron(it: &serde_json::Value) -> Vec<f64> {
    let nums = |k: &str| it[k].as_array().map(|a| a.iter().filter_map(|v| v.as_f64()).collect::<Vec<_>>()).unwrap_or_default();
    let (p, sizes, indices) = (nums("positions"), nums("sizes"), nums("indices"));
    let mut d = vec![(p.len() / 3) as f64];
    for c in p.chunks_exact(3) { d.extend([c[0], c[2], -c[1]]) }
    let mut at = 0;
    for n in sizes {
        let n = n as usize;
        if at + n > indices.len() { break }
        d.push(n as f64);
        d.extend(&indices[at..at + n]);
        at += n;
    }
    d
}
