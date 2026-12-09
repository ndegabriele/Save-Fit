import ActivityKit
import Foundation

// KEEP IN SYNC: an identical copy lives in modules/workout-activity/ios/WorkoutActivityAttributes.swift.
// ActivityKit matches the app's activity to this widget by the type's name and its JSON shape,
// so both copies must declare exactly the same fields.

/// The Live Activity for a workout in progress (Lock Screen + Dynamic Island).
struct WorkoutActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// Exercise name, "Rest" or "Get ready".
    var title: String
    /// "Set 2 of 3 · Left side", "Next: Squats" ...
    var detail: String
    /// "ready" (get-ready countdown), "work", "rest" or "done".
    var phase: String
    var paused: Bool
    /// Workout sounds switched off from the Live Activity's speaker button.
    var muted: Bool
    /// Timed phases: when the timer started and ends (both set while it runs).
    var timerStart: Date?
    var timerEnd: Date?
    /// Timed phases while paused: seconds left and the phase's full length.
    var remaining: Double?
    var duration: Double?
    /// Untimed moves: "12" + "reps", "400" + "m".
    var amount: String?
    var unit: String?
    /// Move number (1-based) and how many moves the workout has.
    var position: Int
    var total: Int
    /// A tiny JPEG still from the coach's clip (Live Activities can't show video).
    var thumb: Data?
  }

  var workoutTitle: String
  var coach: String
}
