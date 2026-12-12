import crypto from "node:crypto";

export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });

  // Build-time AES-256-GCM + PBKDF2-SHA256 encryption for passphrase-gated case studies
  eleventyConfig.addFilter("encryptHtml", function (plaintext) {
    const rawPass = process.env.WORK_PASSPHRASE || "intersection";
    const pass = rawPass.trim().toLowerCase();
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const iterations = 100000;
    const key = crypto.pbkdf2Sync(pass, salt, iterations, 32, "sha256");
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([cipher.update(String(plaintext || ""), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const combined = Buffer.concat([enc, tag]);
    return JSON.stringify({
      v: 1,
      iter: iterations,
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      ct: combined.toString("base64")
    });
  });

  return {
    dir: {
      input: "src",
      includes: "_includes",
      data: "_data",
      output: "_site"
    },
    templateFormats: ["njk", "md", "html"],
    htmlTemplateEngine: "njk",
    markdownTemplateEngine: "njk"
  };
}
