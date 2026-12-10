// Pressing Run in Xcode installs a Release build by default: the JavaScript is bundled into the
// app, so it opens straight away like a normal app (no "Finding dev servers" screen, no Metro on
// the Mac, much faster to launch and run). For development with live reload, prebuild with
// WODSTASH_IOS_DEBUG=1 (npm run prebuild:ios:dev) and start Metro with npm run start:dev.
//
// Run also launches the app WITHOUT Xcode's debugger ("Debug executable" off). With the debugger
// attached, iOS runs the app much slower: launch drags, the workout timer stalls and its sounds
// break up, and Xcode freezes or kills the app when you rebuild. The catch: the app's logs no
// longer show in Xcode's console (Console.app on the Mac still has them).
const fs = require('fs');
const path = require('path');
const { withFinalizedMod } = require('expo/config-plugins');

module.exports = function withReleaseScheme(config) {
  if (process.env.WODSTASH_IOS_DEBUG === '1') return config;
  return withFinalizedMod(config, [
    'ios',
    async (cfg) => {
      const { platformProjectRoot, projectName } = cfg.modRequest;
      const scheme = path.join(platformProjectRoot, `${projectName}.xcodeproj`, 'xcshareddata', 'xcschemes', `${projectName}.xcscheme`);
      if (fs.existsSync(scheme)) {
        const xml = fs.readFileSync(scheme, 'utf8');
        fs.writeFileSync(
          scheme,
          xml
            .replace(/(<LaunchAction\s+buildConfiguration\s*=\s*")Debug(")/, '$1Release$2')
            .replace(/(<LaunchAction[^>]*?selectedDebuggerIdentifier\s*=\s*")[^"]*(")/, '$1$2')
            .replace(/(<LaunchAction[^>]*?selectedLauncherIdentifier\s*=\s*")[^"]*(")/, '$1Xcode.IDEFoundation.Launcher.PosixSpawn$2'),
        );
      }
      return cfg;
    },
  ]);
};
