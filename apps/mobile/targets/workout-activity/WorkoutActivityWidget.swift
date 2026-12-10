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
        // Top: the still on the left, the status ring on the right, nothing in the middle.
        DynamicIslandExpandedRegion(.leading) {
          Thumb(state: s, size: 40, radius: 12)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          StatusRing(state: s, size: 40)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          // The expanded island has a fixed maximum height (about 160 pt); anything taller is
          // cut off at the bottom, so this stays compact: one tight title block, then the controls.
          VStack(alignment: .leading, spacing: 6) {
            Titles(state: s, fallback: "", titleSize: 15, detailSize: 12, spacing: 0)
            BottomBar(state: s, valueSize: 22, buttonSize: 32)
          }
          .padding(.horizontal, 4)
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
    VStack(spacing: 14) {
      // Top: the still and the move on the left, the status ring on the right.
      HStack(alignment: .center, spacing: 12) {
        Thumb(state: state, size: 52, radius: 15)
        Titles(state: state, fallback: attributes.workoutTitle, titleSize: 17)
        Spacer(minLength: 8)
        StatusRing(state: state, size: 52)
      }
      // Bottom: timer or reps on the left, the controls in the middle, sound on the right.
      BottomBar(state: state, valueSize: 30, buttonSize: 44)
    }
    .padding(16)
  }
}

/// The move's name and its second line (set, side, "Next: …", "Paused").
private struct Titles: View {
  let state: State
  let fallback: String
  let titleSize: CGFloat
  var detailSize: CGFloat = 13
  var spacing: CGFloat = 2

  var body: some View {
    VStack(alignment: .leading, spacing: spacing) {
      Text(state.title)
        .font(.system(size: titleSize, weight: .semibold))
        .foregroundStyle(.white)
        .lineLimit(1)
      let line = state.subtitle(fallback)
      if !line.isEmpty {
        Text(line)
          .font(.system(size: detailSize))
          .foregroundStyle(.white.opacity(0.6))
          .lineLimit(1)
      }
    }
  }
}

/// Timer or reps | previous, play-pause, next | sound. The side columns share the leftover
/// width equally, so the controls sit exactly in the middle.
private struct BottomBar: View {
  let state: State
  let valueSize: CGFloat
  let buttonSize: CGFloat

  var body: some View {
    HStack(spacing: 8) {
      MoveValue(state: state, size: valueSize)
        .frame(maxWidth: .infinity, alignment: .leading)
      Controls(state: state, size: buttonSize)
        .fixedSize()
      Button(intent: WorkoutMuteIntent()) {
        ControlIcon(name: state.muted ? "speaker.slash.fill" : "speaker.wave.2.fill", size: buttonSize * 0.82, filled: false)
      }
      .buttonStyle(.plain)
      .frame(maxWidth: .infinity, alignment: .trailing)
    }
  }
}

// MARK: - Pieces

/// The still from the coach's clip, or the wodstash logo when there isn't one.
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
        // No still yet (no clip, still loading, or dropped for size): the wodstash logo tile.
        // The arrow is transparent around it, so it sits on the same tinted tile as before.
        ZStack {
          state.tint.opacity(0.18)
          Image("AppMark")
            .resizable()
            .aspectRatio(contentMode: .fill)
        }
      }
    }
    .frame(width: size, height: size)
    .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
  }
}

/// The current move's timer (frozen while paused), or its reps / distance, left-aligned.
private struct MoveValue: View {
  let state: State
  let size: CGFloat

  var body: some View {
    Group {
      if state.timed {
        TimerText(state: state)
          .font(.system(size: size, weight: .bold, design: .rounded))
          .monospacedDigit()
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .multilineTextAlignment(.leading)
      } else {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(state.amount ?? "")
            .font(.system(size: size, weight: .bold, design: .rounded))
            .monospacedDigit()
          if let unit = state.unit {
            Text(unit)
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(.white.opacity(0.6))
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      }
    }
    .foregroundStyle(state.paused ? Color.white.opacity(0.5) : state.tint)
  }
}

/// Top right: how the workout is going. The ring runs down with the current timer (on its own,
/// no updates needed) or, on rep moves, fills with moves done; inside is "3/12".
private struct StatusRing: View {
  let state: State
  let size: CGFloat

  private var line: CGFloat { max(3, size * 0.08) }
  private var done: Double {
    guard state.total > 0 else { return 0 }
    let finished = state.phase == "done" ? state.total : max(0, state.position - 1)
    return Double(finished) / Double(state.total)
  }

  var body: some View {
    if state.total > 0 {
      ZStack {
        Circle().stroke(Color.white.opacity(0.14), lineWidth: line)
        if !state.paused, let start = state.timerStart, let end = state.timerEnd, end > start, end > .now {
          ProgressView(timerInterval: start...end, countsDown: true) {
            EmptyView()
          } currentValueLabel: {
            EmptyView()
          }
          .progressViewStyle(.circular)
          .tint(state.tint)
        } else {
          Circle()
            .trim(from: 0, to: staticFraction)
            .stroke(state.paused ? Color.white.opacity(0.5) : state.tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
            .rotationEffect(.degrees(-90))
        }
        Text(state.phase == "done" ? "\(state.total)" : "\(max(state.position, 0))/\(state.total)")
          .font(.system(size: size * 0.24, weight: .bold, design: .rounded))
          .monospacedDigit()
          .foregroundStyle(.white)
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .padding(line + 2)
      }
      .frame(width: size, height: size)
    }
  }

  /// Paused timer: what's left of it. Otherwise: moves done.
  private var staticFraction: Double {
    if let remaining = state.remaining, let duration = state.duration, duration > 0 {
      return max(0, min(1, remaining / duration))
    }
    return done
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

/// Previous, play / pause, next. Each runs an intent in the app, which drives the real player.
private struct Controls: View {
  let state: State
  let size: CGFloat

  var body: some View {
    HStack(spacing: 10) {
      Button(intent: WorkoutPreviousIntent()) {
        ControlIcon(name: "backward.fill", size: size * 0.86, filled: false)
      }
      .buttonStyle(.plain)
      Button(intent: WorkoutTogglePauseIntent()) {
        ControlIcon(name: state.paused ? "play.fill" : "pause.fill", size: size * 1.1, filled: true, tint: state.tint)
      }
      .buttonStyle(.plain)
      Button(intent: WorkoutNextIntent()) {
        ControlIcon(name: "forward.fill", size: size * 0.86, filled: false)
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
