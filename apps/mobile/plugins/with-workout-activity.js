// The app side of the workout Live Activity (targets/workout-activity is the widget side).
//  - Info.plist: NSSupportsLiveActivities, so the app may start one.
//  - Compiles the Live Activity's button intents into the app too. With them in the app,
//    iOS runs a tapped button's intent inside the app, where the WorkoutActivity module
//    (modules/workout-activity) passes it to the player.
// App Intents have to be in the app target itself (not a pod) for iOS to find them, hence the copy.
const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const INTENTS = 'WorkoutActivityIntents.swift';

module.exports = function withWorkoutActivity(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.NSSupportsLiveActivities = true;
    return cfg;
  });

  config = withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const { projectRoot, platformProjectRoot, projectName } = cfg.modRequest;
      const from = path.join(projectRoot, 'targets', 'workout-activity', INTENTS);
      const to = path.join(platformProjectRoot, projectName, INTENTS);
      fs.copyFileSync(from, to);
      return cfg;
    },
  ]);

  config = withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const projectName = cfg.modRequest.projectName;
    const filepath = `${projectName}/${INTENTS}`;
    if (!project.hasFile(filepath)) {
      const target = IOSConfig.XcodeUtils.getApplicationNativeTarget({ project, projectName });
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: projectName, project, targetUuid: target.uuid });
    }
    return cfg;
  });

  return config;
};
