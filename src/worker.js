const HOST_PREFIX_MAP = {
  "coachwrightrv.com": "/coachwright",
  "www.coachwrightrv.com": "/coachwright",
  "campsilvia.com": "/campsilvia",
  "www.campsilvia.com": "/campsilvia",
  "ochenas.com": "/ochenas",
  "www.ochenas.com": "/ochenas",
  "wkrp.ochenas.com": "/wkrp",
  "concerts.ochenas.com": "/concerts"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = (request.headers.get("host") || url.hostname).split(":")[0].toLowerCase();

    if (url.pathname.startsWith("/assets/")) {
      return env.ASSETS.fetch(new Request(new URL(url.pathname, "https://assets.local")));
    }

    const prefix = HOST_PREFIX_MAP[host] || "/ochenas";
    let cleanPath = url.pathname;
    if (cleanPath.endsWith("/index.html")) {
      cleanPath = cleanPath.slice(0, -"index.html".length);
    } else if (!cleanPath.endsWith("/") && !cleanPath.split("/").pop().includes(".")) {
      cleanPath += "/";
    }

    const targetPath = `${prefix}${cleanPath}`;
    return env.ASSETS.fetch(new Request(new URL(targetPath, "https://assets.local")));
  }
};
