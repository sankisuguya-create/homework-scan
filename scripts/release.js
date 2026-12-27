// release.json を書く：node scripts/release.js <コミット番号> [書き出す先]。main に入った後、検査を通ってから GitHub の自動処理が動かす
const fs = require("fs"), path = require("path"), crypto = require("crypto"), root = path.join(__dirname, ".."), ver = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(ver || "")) throw new Error("コミット番号（40字）を渡してください");
const files = {};
["server.js", "Index.html"].forEach(n => { files[n] = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, "dist/auto", n))).digest("hex"); });
fs.writeFileSync(process.argv[3] || path.join(root, "release.json"),
  JSON.stringify({ note: "学校の宿題チェックが使う版。GitHub の自動処理が書く（直接直さない）", ver, at: new Date().toISOString(), files }, null, 1) + "\n");
