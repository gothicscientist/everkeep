/** "What to save" as the pages see it. The real rule is a separate change (T022). */
import express from 'express';
import type { SqliteStores } from '../../src/store/sqlite.js';
import type { ClipRecord } from '../../src/store/types.js';
import type { SaveChoice } from '../../src/ui/whatToSave.js';

export function withSaveChoices<App extends express.RequestHandler>(real: App, stores: SqliteStores) {
  const choices = new Map<string, SaveChoice>();
  const calls: string[] = [];
  const list = stores.cameras.list.bind(stores.cameras);
  stores.cameras.list = async (accountIds) =>
    (await list(accountIds)).map((camera) => ({
      ...camera,
      saveChoice: choices.get(camera.deviceId) ?? { kinds: 'everything' },
    }));

  const app = express();
  const form = express.urlencoded({ extended: false });
  app.post('/api/settings/what-to-save', form, (req, res) => {
    const { deviceId, mode, kinds } = req.body as Record<string, string | string[]>;
    const chosen = mode === 'everything' ? 'everything' : ([kinds ?? []].flat() as SaveChoice['kinds']);
    calls.push(`choose ${String(deviceId)} ${String(chosen)}`);
    choices.set(String(deviceId), { kinds: chosen });
    res.redirect(303, `/settings#save-${encodeURIComponent(String(deviceId))}`);
  });
  app.post('/api/clips/save-anyway', form, async (req, res) => {
    const { clipId } = req.body as Record<string, string>;
    calls.push(`save ${clipId}`);
    const clip = await stores.clips.get(clipId!);
    // The real backup worker takes it from here.
    await stores.clips.update({ ...clip!, status: 'waiting', reason: undefined, nextAttemptAt: Date.now() });
    res.redirect(303, '/clips');
  });
  app.use(real);

  return {
    app,
    /** Every choice and save, in order. */
    calls,
    set: (deviceId: string, choice: SaveChoice) => void choices.set(deviceId, choice),
    skip: (clip: ClipRecord) =>
      stores.clips.update({
        ...clip, status: 'not_saved', reason: 'skipped_by_you' as ClipRecord['reason'], nextAttemptAt: undefined,
      }),
  };
}
