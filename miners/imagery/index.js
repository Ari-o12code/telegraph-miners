import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { asksMethod, guide } from "./guide.js";
import { analyse } from "./scene.js";

const cache = new TtlCache();

// A question on method or meaning gets its answer first, then what the image of the place shows.
async function look(params, ai) {
  const asked = params.question || params.location;
  if (!asksMethod(asked)) return analyse(params);
  const scene = await analyse(params).catch((error) => error);
  const failed = scene instanceof Error;
  const named = !params.question || params.question.toLowerCase().includes(params.location.toLowerCase().split(",")[0]);
  const said = await guide(asked, ai, failed ? "" : scene.answer);
  if (!said) { if (failed) throw scene; return scene; }
  return failed ? { location: null, findings: [], summary: said.text, answer: said.text, judged_by: said.by } : { ...scene, answer: named ? `${said.text} ${scene.answer}` : said.text, judged_by: said.by };
}

export default createService({
  about: { service: "Satellite images", paths: ["/v1/scene?location=Lake%20Mead"], sources: ["contains modified Copernicus Sentinel data", "Earth Search by Element 84", "place notes from Wikipedia, CC BY-SA 4.0", "place search by OpenStreetMap contributors, ODbL", "town names from GeoNames, CC BY 4.0"] },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s\S+\s/, link: /https?:/i, digits: /\d/ },
  routes: {
    "/v1/scene": {
      params: { location: { required: true, max: 400 } },
      reads: "location",
      handle: (params, env) => cache.get(JSON.stringify(params).toLowerCase(), 3_600_000, () => look(params, env.AI)),
    },
  },
});
