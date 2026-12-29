import { TtlCache } from "../../lib/cache.js";
import { createService } from "../../lib/service.js";
import { evaluate } from "./evaluate.js";

const cache = new TtlCache();

export default createService({
  about: {
    service: "Model answer grading",
    paths: ["/v1/grade?task=What%20is%20the%20capital%20of%20Australia%3F&output=Sydney"],
    sources: ["the task and the answer you send", "a language model that solves the task before it grades"],
  },
  tellsRefusals: true,
  kinds: { sentence: /\?|\s\S+\s\S+\s/, code: /[{};]|=>/, digits: /\d/, lines: /\n/ },
  routes: {
    "/v1/grade": {
      params: { task: { required: true, max: 6000, multiline: true }, output: { max: 6000, multiline: true } },
      reads: "task",
      handle: (params, env) => cache.get(JSON.stringify(params), 30 * 60_000, () => evaluate(params, env.AI)),
    },
  },
});
