import { MODEL_SMALL, SMALL_NAME, ask, tidy } from "../../lib/model.js";

// Standard facts about reading satellite images, each with the words that call for it.
const FACTS = [
  [/\bndvi\b|\bvegetation (?:index|health|vigou?r|stress)\b|\bcrop (?:health|stress|vigou?r)\b/i, "NDVI is (near infrared - red) / (near infrared + red), bands 8 and 4 on Sentinel-2. It runs from -1 to 1: above about 0.6 is dense, healthy growth, 0.2 to 0.5 is sparse growth or grass, 0 to 0.2 is bare soil or buildings, and water is below 0. A fall against the same season in other years points to stress, harvest or clearing"],
  [/\bndwi\b|\b(?:map|detect|measure|find|spot|delineat)\w*\b.{0,40}\b(?:water|lakes?|reservoirs?|flood\w*|shorelines?)\b/i, "NDWI is (green - near infrared) / (green + near infrared), bands 3 and 8 on Sentinel-2. Open water comes out above 0, land below it"],
  [/\bnbr\b|\bburn\w* (?:severity|scars?|areas?|index|ratio)\b|\bwildfire (?:damage|extent)\b/i, "The burn ratio NBR is (near infrared - shortwave infrared) / (near infrared + shortwave infrared), bands 8 and 12 on Sentinel-2. The value before a fire minus the value after it, dNBR, shows severity: above 0.27 is moderate and above 0.66 is high"],
  [/\bndbi\b|\bbuilt[- ]?up (?:index|areas?)\b|\burban (?:sprawl|growth|expansion|heat)\b/i, "NDBI is (shortwave infrared - near infrared) / (shortwave infrared + near infrared), bands 11 and 8 on Sentinel-2, and is high over buildings and bare soil. Growth of a town shows as pixels that go from vegetation to built-up between two images of the same season"],
  [/\bndsi\b|\b(?:tell|separate|distinguish|differentiate)\w*\b.{0,40}\bsnow\b|\bsnow (?:index|from cloud)\b/i, "NDSI is (green - shortwave infrared) / (green + shortwave infrared), bands 3 and 11 on Sentinel-2. Snow is above about 0.4, while cloud stays bright in shortwave infrared and falls below it"],
  [/\bsar\b|\bradar\b|\bsentinel-?1\b|\b(?:through|under|despite|persistent|heavy) clouds?\b|\bcloud(?:y| cover| cover(?:ed|age))\b.{0,60}\b(?:see|image|map|monitor|sensor|use)\b|\bat night\b/i, "Radar, such as Sentinel-1's C band, sees through cloud and at night, which optical images can't. Smooth open water sends little signal back, so floods show dark against brighter land"],
  [/\bfalse[- ]colou?r\b|\bband (?:combination|composite)s?\b|\bcomposites?\b/i, "True colour uses red, green and blue, bands 4, 3 and 2 on Sentinel-2. False colour puts near infrared in the red channel (8, 4, 3), so healthy plants show bright red, water nearly black and towns grey-blue. Shortwave infrared (12, 8A, 4) brings out fires and burned ground"],
  [/\b(?:spatial )?resolution\b|\bpixel size\b|\b(?:count|see|identify|detect|resolve)\w*\b.{0,40}\b(?:cars?|ships?|vehicles?|aircraft|planes?|people|houses?)\b/i, "Sentinel-2 has pixels of 10, 20 and 60 metres, Landsat 8 and 9 have 30 metres with a 15 metre panchromatic band, and MODIS 250 metres to 1 kilometre. An object needs several pixels across it to be recognised, so counting cars or small boats takes commercial images of about 30 to 50 centimetres"],
  [/\brevisit\b|\bhow often\b|\btemporal resolution\b/i, "Sentinel-2's pair of satellites passes the same place about every 5 days at the equator, and Landsat 8 and 9 together every 8 days. Cloud makes the usable gap longer"],
  [/\bthermal\b|\bsurface temperature\b|\bheat island\b/i, "Surface temperature comes from thermal infrared bands, such as Landsat's TIRS, taken at 100 metres and shared at 30. It is the heat of the ground and roofs, not of the air"],
  [/\binsar\b|\bsubsid\w*\b|\bground (?:movement|deformation)\b|\blandslides?\b/i, "Radar interferometry (InSAR) compares the phase of two radar passes and measures ground movement down to millimetres to centimetres, as over sinking cities, volcanoes and faults"],
  [/\bcompar\w*\b.{0,60}\b(?:images?|dates?|seasons?|years?)\b|\bchange detection\b|\b(?:false|apparent) (?:change|positive|loss)\w*\b/i, "Compare images of the same season, with cloud and its shadow masked out, corrected to surface reflectance and lined up to the pixel. Otherwise season, sun angle, haze or a shift of the image looks like change on the ground"],
];

const METHOD = /\b(?:which|what) (?!does|do|did|is|are|was|can|has|the)(?:\w+[- ]){0,3}(?:bands?|index|indices|sensors?|satellites?|methods?|techniques?|resolution|composites?|combination|steps?|data|imagery|limitations?|cause|explanation|conclusion)\b|\bhow (?:would|could|can|do|does|should|is|are|to)\b|\bwhy\b|\bwhat (?:does|do|would|could|might) .{3,120}\b(?:mean|indicate|suggest|imply|tell|cause|explain)\b|\bdifference between\b|\bexplain\b|\bcalculate\b|\bif (?:a|an|the)\b/i;

export const asksMethod = (question) => METHOD.test(question);

const RULES = `You answer a question about reading satellite images, as an experienced remote sensing analyst.
- The notes hold standard facts, and sometimes measurements that were just read from Sentinel-2 for the place. Use them and never contradict the measurements. Never invent a measurement, a date or an event.
- The first sentence is the answer itself. Then one to four sentences with the reason, the bands or index that apply, and the main thing that could mislead. Answer every part of the question.
Field: "answer": the full reply in plain sentences.`;

// The answer to a question on method or meaning. Null when neither the model nor the facts cover it.
export async function guide(question, ai, scene) {
  const facts = FACTS.filter(([pattern]) => pattern.test(question)).map(([, fact]) => fact).slice(0, 3);
  const text = [question, facts.length && `[Standard facts] ${facts.join(". ")}.`, scene && `[Measured from Sentinel-2] ${scene}`].filter(Boolean).join("\n\n");
  const said = await ask(ai, RULES, text, ({ answer }) => (tidy(answer, 1800).length > 20 ? tidy(answer, 1800) : null), { model: MODEL_SMALL, maxTokens: 1300 }).catch(() => null);
  if (said) return { text: said, by: SMALL_NAME };
  return facts.length ? { text: `${facts.join(". ")}.`, by: "standard remote sensing references" } : null;
}
