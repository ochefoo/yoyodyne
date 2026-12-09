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
    const host = url.hostname.toLowerCase();

    if (url.pathname.startsWith("/assets/")) {
      return env.ASSETS.fetch(request);
    }

    const prefix = HOST_PREFIX_MAP[host] || "/ochenas";
    const rewritten = new URL(request.url);
    rewritten.pathname = `${prefix}${url.pathname === "/" ? "/index.html" : url.pathname}`;

    return env.ASSETS.fetch(new Request(rewritten.toString(), request));
  }
};
