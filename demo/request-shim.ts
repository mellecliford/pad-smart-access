export function getRequest() { return new Request(typeof location !== "undefined" ? location.href : "http://demo.local/", { headers: { "x-forwarded-for": "demo-browser" } }); }
