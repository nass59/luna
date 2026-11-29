import { defineConfig } from '@trigger.dev/sdk';

export default defineConfig({
  // Not a secret: it only names the project; the CLI login or a key grants access.
  project: 'proj_triqnveyokawxpoogjve',
  dirs: ['./src/tasks'],
  // A hung run (stuck R2 download, runaway encode) stops after 5 min of compute.
  // ~3 s per photo locally, so this is a ceiling, not a target.
  maxDuration: 300,
  build: {
    // @luna/db imports 'server-only', which throws unless resolved with the
    // react-server condition (Next sets it for server code). The job is server code too.
    conditions: ['react-server'],
    // sharp ships a native libvips binary per platform; bundling it would break.
    // Left external, it's installed in the deploy image for linux.
    external: ['sharp'],
  },
});
