// Pressing Run in Xcode installs a Release build by default: the JavaScript is bundled into the
// app, so it opens straight away like a normal app (no "Finding dev servers" screen, no Metro on
// the Mac, much faster to launch and run). For development with live reload, prebuild with
// SAVEFIT_IOS_DEBUG=1 (npm run prebuild:ios:dev) and start Metro with npm run start:dev.
const fs = require('fs');
const path = require('path');
const { withFinalizedMod } = require('expo/config-plugins');

module.exports = function withReleaseScheme(config) {
  if (process.env.SAVEFIT_IOS_DEBUG === '1') return config;
  return withFinalizedMod(config, [
    'ios',
    async (cfg) => {
      const { platformProjectRoot, projectName } = cfg.modRequest;
      const scheme = path.join(platformProjectRoot, `${projectName}.xcodeproj`, 'xcshareddata', 'xcschemes', `${projectName}.xcscheme`);
      if (fs.existsSync(scheme)) {
        const xml = fs.readFileSync(scheme, 'utf8');
        fs.writeFileSync(scheme, xml.replace(/(<LaunchAction\s+buildConfiguration\s*=\s*")Debug(")/, '$1Release$2'));
      }
      return cfg;
    },
  ]);
};
