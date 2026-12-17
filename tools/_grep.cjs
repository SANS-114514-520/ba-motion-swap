const fs = require("fs");
const lines = fs.readFileSync("app.js", "utf8").split(/\r?\n/);
console.log(lines.slice(26, 53).map((l, i) => (27 + i) + ": " + l).join("\n"));
