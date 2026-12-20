// Regenerates HEEDKEA brand PNGs from committed base64 sources.
// Why: binary assets cannot travel through every push path; the .b64
// files are the source of truth and this runs before EAS builds.
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "assets", "images");
for (const name of ["icon", "splash", "adaptive-icon", "favicon", "notification-icon", "onboarding_elderly", "onboarding_young"]) {
  const b64 = fs.readFileSync(path.join(dir, `${name}.png.b64`), "utf8");
  fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.from(b64, "base64"));
  console.log(`brand asset: ${name}.png`);
}
