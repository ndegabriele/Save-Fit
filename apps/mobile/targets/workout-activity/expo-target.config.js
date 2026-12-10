/**
 * Live Activity for a workout in progress: Lock Screen banner + Dynamic Island, with
 * previous / play-pause / next buttons. Built by @bacons/apple-targets on `expo prebuild`.
 * No App Group needed (free Apple IDs can't sign one): the app sends everything the widget
 * shows through ActivityKit, including the thumbnail.
 * @type {import('@bacons/apple-targets/app.plugin').Config}
 */
module.exports = {
  type: 'widget',
  name: 'WorkoutActivity',
  displayName: 'wodstash',
  bundleIdentifier: '.workoutactivity',
  // Interactive Live Activity buttons (LiveActivityIntent) need iOS 17.
  deploymentTarget: '17.0',
  colors: {
    $accent: '#C9FB10',
  },
};
