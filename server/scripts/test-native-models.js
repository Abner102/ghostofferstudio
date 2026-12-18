import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { nativeAssignment } from '../src/services/intelligence.js';
import { chat, probe } from '../src/services/native-chat.js';
loadEnv({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });
for (const code of ['basic', 'pro', 'premium']) {
  try {
    const { provider, modelId } = nativeAssignment(code);
    const keyName = 'STUDIO_' + provider.toUpperCase() + '_KEY';
    const apiKey = process.env[keyName]?.trim();
    if (!apiKey) {
      console.error(code, 'BLOCKED', keyName, 'is missing');
      process.exitCode = 1;
      continue;
    }
    const selected = { provider, model: modelId, apiKey, input_cost: 0, output_cost: 0 };
    await probe((system, user, limit, tool) =>
      chat(selected, system, user, limit, 90000, tool, async () => async () => {}),
    );
    console.log(code, 'PASS live tool round trip');
  } catch (error) {
    console.error(
      code,
      'FAIL',
      /^HTTP \d{3}$/.test(error.message) ? error.message : 'Check configuration, connectivity and tool support.',
    );
    process.exitCode = 1;
  }
}
