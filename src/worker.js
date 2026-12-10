const HOST_PREFIX_MAP = {
  "coachwrightrv.com": "/coachwright",
  "www.coachwrightrv.com": "/coachwright",
  "campsilvia.com": "/campsilvia",
  "www.campsilvia.com": "/campsilvia",
  "ochenas.com": "/ochenas",
  "www.ochenas.com": "/ochenas",
  "wkrp.ochenas.com": "/wkrp",
  "concerts.ochenas.com": "/concerts",
  "werkstatt.ochenas.com": "/werkstatt",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = (request.headers.get("host") || url.hostname).split(":")[0].toLowerCase();

    if (url.pathname.startsWith("/assets/")) {
      return env.ASSETS.fetch(request);
    }

    const prefix = HOST_PREFIX_MAP[host] || "/ochenas";
    let cleanPath = url.pathname;
    if (cleanPath.endsWith("/")) {
      cleanPath += "index.html";
    } else if (!cleanPath.split("/").pop().includes(".")) {
      cleanPath += "/index.html";
    }

    const targetPath = `${prefix}${cleanPath}`;
    const assetUrl = new URL(targetPath, url.origin);

    return env.ASSETS.fetch(new Request(assetUrl, {
      method: request.method,
      headers: request.headers
    }));
  }
};
