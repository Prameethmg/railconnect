// Run once per WhatsApp Business account: creates the 12 Flows (4 forms x 3 languages) as drafts.
import { LANGS } from "./data.ts";
import { FORM_NAMES, flowJson } from "./forms.ts";
import { graph } from "./whatsapp.ts";

const { WA_TOKEN, WABA_ID } = process.env;
if (!WA_TOKEN || !WABA_ID) {
  console.error("Set WA_TOKEN and WABA_ID in .env first.");
  process.exit(1);
}

const stamp = Date.now(); // Flow names must be unique
const ids: Record<string, string> = {};
for (const form of FORM_NAMES)
  for (const lang of LANGS) {
    const res = await graph(`${WABA_ID}/flows`, {
      name: `railconnect_${form}_${lang}_${stamp}`,
      categories: ["OTHER"],
      flow_json: JSON.stringify(flowJson(form, lang)),
    });
    if (res.validation_errors?.length) {
      console.error(`${form}/${lang}:`, JSON.stringify(res.validation_errors, null, 2));
      process.exit(1);
    }
    ids[`${form}:${lang}`] = res.id;
    console.log(`Created ${form} (${lang})`);
  }

await Bun.write("flows.json", JSON.stringify(ids, null, 2));
console.log("Done. Start the bot with: bun start");
