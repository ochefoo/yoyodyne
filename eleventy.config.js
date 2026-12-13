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

  const normalizePillars = (itemOrData) => {
    const d = itemOrData?.data || itemOrData || {};
    if (Array.isArray(d.pillars) && d.pillars.length) {
      return d.pillars.filter(Boolean);
    }
    if (typeof d.category === "string" && d.category.trim()) {
      return [d.category.trim()];
    }
    return ["Digital"];
  };

  const normalizeProjects = (itemOrData) => {
    const d = itemOrData?.data || itemOrData || {};
    const out = [];
    if (Array.isArray(d.projects)) {
      d.projects.forEach((p) => { if (p) out.push(String(p).trim()); });
    }
    if (typeof d.project === "string" && d.project.trim()) {
      const single = d.project.trim();
      if (!out.includes(single)) out.push(single);
    }
    return out;
  };

  // Collection helpers for multi-pillar & multi-project Journal <-> Project linking
  eleventyConfig.addFilter("getPillars", (itemOrData) => normalizePillars(itemOrData));
  eleventyConfig.addFilter("getProjects", (itemOrData) => normalizeProjects(itemOrData));

  eleventyConfig.addFilter("byProject", function (items, projectSlug) {
    if (!Array.isArray(items) || !projectSlug) return [];
    return items.filter((item) => normalizeProjects(item).includes(projectSlug));
  });

  eleventyConfig.addFilter("byCategory", function (items, category) {
    if (!Array.isArray(items) || !category) return [];
    return items.filter((item) => normalizePillars(item).includes(category));
  });

  const escAttr = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  // Markdown/Nunjucks authoring shortcodes for project & journal pages
  eleventyConfig.addShortcode("figure", function (src, caption = "", variant = "default", alt = "") {
    const cleanVariant = String(variant || "default").trim().toLowerCase();
    const variantClass =
      cleanVariant && cleanVariant !== "default" ? ` hub-figure--${cleanVariant}` : "";
    const altText = escAttr(alt || caption || "Project illustration");
    const capHtml = caption ? `<figcaption>${escAttr(caption)}</figcaption>` : "";
    return `<figure class="hub-figure${variantClass}"><div class="hub-figure__stage"><img src="${escAttr(src)}" alt="${altText}" loading="lazy" /></div>${capHtml}</figure>`;
  });

  eleventyConfig.addShortcode("figurePair", function (src1, cap1, src2, cap2, src3, cap3) {
    const items = [
      { src: src1, cap: cap1 },
      { src: src2, cap: cap2 },
      ...(src3 ? [{ src: src3, cap: cap3 }] : [])
    ];
    const gridClass = items.length === 3 ? "hub-figure-grid hub-figure-grid--3" : "hub-figure-grid";
    const figures = items
      .map(
        (it) =>
          `<figure class="hub-figure"><div class="hub-figure__stage"><img src="${escAttr(it.src)}" alt="${escAttr(it.cap || "Project image")}" loading="lazy" /></div>${it.cap ? `<figcaption>${escAttr(it.cap)}</figcaption>` : ""}</figure>`
      )
      .join("");
    return `<div class="${gridClass}">${figures}</div>`;
  });

  eleventyConfig.addShortcode("callout", function (title, body) {
    const titleHtml = title
      ? `<div class="ds-mono" style="font-size:0.74rem; letter-spacing:0.06em; text-transform:uppercase; color:#EDE4D3; margin-bottom:0.35rem; font-weight:700;">${escAttr(title)}</div>`
      : "";
    return `<aside class="hub-callout">${titleHtml}<p style="margin:0;">${escAttr(body)}</p></aside>`;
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
