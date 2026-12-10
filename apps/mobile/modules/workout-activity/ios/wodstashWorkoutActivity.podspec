Pod::Spec.new do |s|
  s.name           = 'wodstashWorkoutActivity'
  # Not 'WorkoutActivity': that's the widget extension's module name, and the app would import the widget's module instead (iOS 17-only), which fails to build.
  s.version        = '1.0.0'
  s.summary        = 'Live Activity (Lock Screen + Dynamic Island) for a wodstash workout in progress'
  s.description    = s.summary
  s.author         = ''
  s.homepage       = 'https://github.com/ndegabriele/save-fit'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,swift}'
  s.frameworks = 'AVFoundation', 'CallKit'
  # Weak: the module also loads on iOS versions without Live Activities (it checks before using them).
  s.weak_frameworks = 'ActivityKit'
end
