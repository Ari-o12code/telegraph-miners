// Test only: exposes the two halves of the certificate check without the public-address guard.
import { connect } from "cloudflare:sockets";
import { canReach, isTrusted } from "../../miners/domain/certificate.js";

export default {
  async fetch(request) {
    const { searchParams } = new URL(request.url);
    const host = searchParams.get("host");
    return Response.json({ reached: await canReach(connect, host, Number(searchParams.get("port")), 3000), trusted: await isTrusted(host, 3000) });
  },
};
