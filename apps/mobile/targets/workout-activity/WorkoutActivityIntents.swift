import AppIntents
import Foundation

// The Live Activity's buttons. This file is compiled into BOTH the widget extension (so the
// buttons can name the intents) and the app (plugins/with-workout-activity.js copies it in).
// Because the app has them too, iOS runs perform() in the app's process: it posts the action,
// the WorkoutActivity module hands it to JavaScript, and the player moves on as if the
// on-screen button was pressed. In the widget's process the post goes nowhere, which is fine.

enum WorkoutActivityAction {
  static let notification = Notification.Name("wodstashWorkoutActivityAction")

  static func send(_ action: String) {
    NotificationCenter.default.post(name: notification, object: nil, userInfo: ["action": action])
  }
}

@available(iOS 17.0, *)
struct WorkoutTogglePauseIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Pause or resume the workout"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    WorkoutActivityAction.send("toggle")
    return .result()
  }
}

@available(iOS 17.0, *)
struct WorkoutNextIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Next move"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    WorkoutActivityAction.send("next")
    return .result()
  }
}

@available(iOS 17.0, *)
struct WorkoutPreviousIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Previous move"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    WorkoutActivityAction.send("prev")
    return .result()
  }
}

@available(iOS 17.0, *)
struct WorkoutMuteIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Mute or unmute workout sounds"
  static let isDiscoverable = false

  func perform() async throws -> some IntentResult {
    WorkoutActivityAction.send("mute")
    return .result()
  }
}
