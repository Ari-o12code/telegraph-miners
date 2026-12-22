// Test only: exposes the certificate probe without the public-address guard.
import { connect } from "cloudflare:sockets";
import { probe } from "../../miners/domain/certificate.js";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    return Response.json(await probe(connect, url.searchParams.get("host"), Number(url.searchParams.get("port")), 3000));
  },
};
