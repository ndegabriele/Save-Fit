import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// What a workout in progress looks like outside the app: the Lock Screen banner and the
// Dynamic Island (compact, minimal and expanded). Everything shown comes from
// WorkoutActivityAttributes.ContentState, which the player updates on every change.
// Timers use the system's own countdown text, so they keep ticking without updates.

@main
struct WorkoutActivityBundle: WidgetBundle {
  var body: some Widget {
    WorkoutLiveActivity()
  }
}

private let lime = Color(red: 0xC9 / 255, green: 0xFB / 255, blue: 0x10 / 255)
/// Rest is violet, like the rest glow in the app's player.
private let rest = Color(red: 0xA7 / 255, green: 0x8B / 255, blue: 0xFA / 255)

private typealias State = WorkoutActivityAttributes.ContentState

private extension State {
  var tint: Color { phase == "rest" ? rest : lime }
  var timed: Bool { timerEnd != nil || remaining != nil }
  var progressText: String { total > 0 ? "\(min(max(position, 1), total)) of \(total)" : "" }
  /// The second line: "Paused" first when it is, then the detail (or `fallback` when there's none).
  func subtitle(_ fallback: String) -> String {
    let base = detail.isEmpty ? fallback : detail
    guard paused else { return base }
    return base.isEmpty ? "Paused" : "Paused · \(base)"
  }
}

struct WorkoutLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
      LockScreenView(attributes: context.attributes, state: context.state)
        .activityBackgroundTint(Color.black.opacity(0.8))
        .activitySystemActionForegroundColor(lime)
    } dynamicIsland: { context in
      let s = context.state
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Thumb(state: s, size: 52, radius: 14)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          BigValue(state: s, size: 30)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(alignment: .leading, spacing: 2) {
            Text(s.title)
              .font(.system(size: 16, weight: .semibold))
              .lineLimit(1)
            Text(s.subtitle(s.progressText))
              .font(.system(size: 13))
              .foregroundStyle(.secondary)
              .lineLimit(1)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(spacing: 10) {
            PhaseProgress(state: s)
            Controls(state: s, size: 44)
          }
          .padding(.horizontal, 4)
          .padding(.top, 4)
        }
      } compactLeading: {
        Thumb(state: s, size: 24, radius: 7)
      } compactTrailing: {
        CompactValue(state: s)
      } minimal: {
        CompactValue(state: s)
      }
      .keylineTint(s.tint)
    }
  }
}

// MARK: - Lock Screen

private struct LockScreenView: View {
  let attributes: WorkoutActivityAttributes
  let state: State

  var body: some View {
    VStack(spacing: 12) {
      HStack(spacing: 12) {
        Thumb(state: state, size: 56, radius: 16)
        VStack(alignment: .leading, spacing: 2) {
          Text(state.title)
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(.white)
            .lineLimit(1)
          Text(state.subtitle(attributes.workoutTitle))
            .font(.system(size: 13))
            .foregroundStyle(.white.opacity(0.65))
            .lineLimit(1)
          if !state.progressText.isEmpty {
            Text("Move \(state.progressText)")
              .font(.system(size: 12, weight: .medium))
              .foregroundStyle(.white.opacity(0.45))
          }
        }
        Spacer(minLength: 8)
        BigValue(state: state, size: 34)
      }
      HStack(spacing: 12) {
        PhaseProgress(state: state)
        Controls(state: state, size: 40)
          .fixedSize()
      }
    }
    .padding(16)
  }
}

// MARK: - Pieces

/// The still from the coach's clip, or a dumbbell when there isn't one yet.
private struct Thumb: View {
  let state: State
  let size: CGFloat
  let radius: CGFloat

  var body: some View {
    Group {
      if let data = state.thumb, let image = UIImage(data: data) {
        Image(uiImage: image)
          .resizable()
          .aspectRatio(contentMode: .fill)
      } else {
        ZStack {
          state.tint.opacity(0.18)
          Image(systemName: state.phase == "rest" ? "pause.circle.fill" : "dumbbell.fill")
            .font(.system(size: size * 0.42, weight: .semibold))
            .foregroundStyle(state.tint)
        }
      }
    }
    .frame(width: size, height: size)
    .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
  }
}

/// Timer for timed phases (frozen while paused), the rep / distance target otherwise.
private struct BigValue: View {
  let state: State
  let size: CGFloat

  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      if state.timed {
        TimerText(state: state)
          .font(.system(size: size, weight: .bold, design: .rounded))
          .monospacedDigit()
          .multilineTextAlignment(.trailing)
          .frame(width: size * 2.6, alignment: .trailing)
      } else {
        Text(state.amount ?? "")
          .font(.system(size: size, weight: .bold, design: .rounded))
          .monospacedDigit()
        if let unit = state.unit {
          Text(unit)
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(.secondary)
        }
      }
    }
    .foregroundStyle(state.paused ? Color.white.opacity(0.5) : state.tint)
  }
}

private struct TimerText: View {
  let state: State

  var body: some View {
    if !state.paused, let end = state.timerEnd, end > .now {
      // showsHours: false keeps it to "0:45"; with hours it reserves room for "0:00:45", which
      // the compact island has no space for (the rest timer came out blank there).
      Text(timerInterval: Date.now...end, countsDown: true, showsHours: false)
    } else {
      Text(clock(state.paused ? (state.remaining ?? 0) : 0))
    }
  }
}

private struct CompactValue: View {
  let state: State

  var body: some View {
    Group {
      if state.paused {
        Image(systemName: "pause.fill")
      } else if state.timed {
        TimerText(state: state)
          .monospacedDigit()
          .lineLimit(1)
          .minimumScaleFactor(0.7)
          .multilineTextAlignment(.trailing)
          .frame(width: 42, alignment: .trailing)
      } else {
        Text(state.amount ?? "")
          .monospacedDigit()
      }
    }
    .font(.system(size: 14, weight: .semibold, design: .rounded))
    .foregroundStyle(state.tint)
  }
}

/// How far through the current timer (moves smoothly on its own), or through the workout for rep moves.
private struct PhaseProgress: View {
  let state: State

  var body: some View {
    Group {
      if !state.paused, let start = state.timerStart, let end = state.timerEnd, end > start {
        ProgressView(timerInterval: start...end, countsDown: false) {
          EmptyView()
        } currentValueLabel: {
          EmptyView()
        }
      } else if let remaining = state.remaining, let duration = state.duration, duration > 0 {
        ProgressView(value: max(0, min(1, 1 - remaining / duration)))
      } else {
        ProgressView(value: state.total > 0 ? Double(max(0, state.position - 1)) / Double(state.total) : 0)
      }
    }
    .progressViewStyle(.linear)
    .tint(state.tint)
    .frame(maxWidth: .infinity)
  }
}

/// Previous, play / pause, next. Each runs an intent in the app, which drives the real player.
private struct Controls: View {
  let state: State
  let size: CGFloat

  var body: some View {
    HStack(spacing: 10) {
      Button(intent: WorkoutPreviousIntent()) {
        ControlIcon(name: "backward.fill", size: size, filled: false)
      }
      .buttonStyle(.plain)
      Button(intent: WorkoutTogglePauseIntent()) {
        ControlIcon(name: state.paused ? "play.fill" : "pause.fill", size: size, filled: true, tint: state.tint)
      }
      .buttonStyle(.plain)
      Button(intent: WorkoutNextIntent()) {
        ControlIcon(name: "forward.fill", size: size, filled: false)
      }
      .buttonStyle(.plain)
      Button(intent: WorkoutMuteIntent()) {
        ControlIcon(name: state.muted ? "speaker.slash.fill" : "speaker.wave.2.fill", size: size, filled: false)
      }
      .buttonStyle(.plain)
    }
  }
}

private struct ControlIcon: View {
  let name: String
  let size: CGFloat
  let filled: Bool
  var tint: Color = lime

  var body: some View {
    Image(systemName: name)
      .font(.system(size: size * 0.38, weight: .bold))
      .foregroundStyle(filled ? Color.black : Color.white)
      .frame(width: size, height: size)
      .background(Circle().fill(filled ? tint : Color.white.opacity(0.16)))
  }
}

private func clock(_ seconds: Double) -> String {
  let s = max(0, Int(seconds.rounded(.up)))
  return String(format: "%d:%02d", s / 60, s % 60)
}
