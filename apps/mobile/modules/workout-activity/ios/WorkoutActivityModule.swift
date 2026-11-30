import ActivityKit
import AVFoundation
import ExpoModulesCore
import UIKit

/// Where the Live Activity's still comes from: a frame of a video at `at` seconds, or an image when `at` is missing.
struct ThumbSource: Record {
  @Field var uri: String = ""
  @Field var at: Double?
}

/// One snapshot of the player, sent from JavaScript (src/lib/live-activity.ts).
struct ActivityStateInput: Record {
  @Field var title: String = ""
  @Field var detail: String = ""
  @Field var phase: String = "work"
  @Field var paused: Bool = false
  /// Epoch milliseconds.
  @Field var timerStart: Double?
  @Field var timerEnd: Double?
  /// Seconds.
  @Field var remaining: Double?
  @Field var duration: Double?
  @Field var amount: String?
  @Field var unit: String?
  @Field var position: Int = 0
  @Field var total: Int = 0
  @Field var thumb: ThumbSource?
}

/// Same name as WorkoutActivityAction.notification in targets/workout-activity/WorkoutActivityIntents.swift,
/// which the app target also compiles: the Live Activity's buttons post it from inside the app.
private let actionNotification = Notification.Name("SaveFitWorkoutActivityAction")

/// Starts, updates and ends the workout Live Activity, and passes its button taps to JavaScript.
public class WorkoutActivityModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("WorkoutActivity")

    Events("onAction")

    OnCreate {
      self.observer = NotificationCenter.default.addObserver(forName: actionNotification, object: nil, queue: .main) { [weak self] note in
        guard let action = note.userInfo?["action"] as? String else { return }
        self?.sendEvent("onAction", ["action": action])
      }
    }

    OnDestroy {
      if let observer = self.observer {
        NotificationCenter.default.removeObserver(observer)
      }
    }

    Function("isSupported") { () -> Bool in
      if #available(iOS 17.0, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    AsyncFunction("start") { (workoutTitle: String, coach: String, state: ActivityStateInput) async in
      if #available(iOS 17.0, *) {
        await WorkoutActivityController.shared.start(workoutTitle: workoutTitle, coach: coach, input: Snapshot(state))
      }
    }

    AsyncFunction("update") { (state: ActivityStateInput) async in
      if #available(iOS 17.0, *) {
        await WorkoutActivityController.shared.update(Snapshot(state))
      }
    }

    AsyncFunction("end") { (state: ActivityStateInput?, dismissAfterSec: Double) async in
      if #available(iOS 17.0, *) {
        await WorkoutActivityController.shared.end(state.map(Snapshot.init), dismissAfterSec: dismissAfterSec)
      }
    }
  }
}

/// A plain copy of ActivityStateInput that can cross into async work.
struct Snapshot: Sendable {
  var title: String
  var detail: String
  var phase: String
  var paused: Bool
  var timerStart: Double?
  var timerEnd: Double?
  var remaining: Double?
  var duration: Double?
  var amount: String?
  var unit: String?
  var position: Int
  var total: Int
  var thumbUri: String?
  var thumbAt: Double?

  init(_ s: ActivityStateInput) {
    title = s.title
    detail = s.detail
    phase = s.phase
    paused = s.paused
    timerStart = s.timerStart
    timerEnd = s.timerEnd
    remaining = s.remaining
    duration = s.duration
    amount = s.amount
    unit = s.unit
    position = s.position
    total = s.total
    thumbUri = s.thumb?.uri.isEmpty == false ? s.thumb?.uri : nil
    thumbAt = s.thumb?.at
  }

  var thumbKey: String? {
    guard let uri = thumbUri else { return nil }
    return "\(uri)@\(thumbAt ?? -1)"
  }
}

@available(iOS 17.0, *)
@MainActor
final class WorkoutActivityController {
  static let shared = WorkoutActivityController()

  /// Stills already made, by source + time. Empty data = that source failed; don't retry it.
  private var thumbs: [String: Data] = [:]
  private var loading: Set<String> = []
  private var latest: Snapshot?

  private var activity: Activity<WorkoutActivityAttributes>? {
    Activity<WorkoutActivityAttributes>.activities.first { $0.activityState == .active || $0.activityState == .stale }
  }

  func start(workoutTitle: String, coach: String, input: Snapshot) async {
    // One workout at a time: anything left over (a crash, an old session) goes first.
    for old in Activity<WorkoutActivityAttributes>.activities {
      await old.end(nil, dismissalPolicy: .immediate)
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    latest = input
    let attributes = WorkoutActivityAttributes(workoutTitle: workoutTitle, coach: coach)
    do {
      _ = try Activity.request(attributes: attributes, content: ActivityContent(state: content(input), staleDate: nil), pushType: nil)
    } catch {
      return
    }
    loadThumb(for: input)
  }

  func update(_ input: Snapshot) async {
    latest = input
    guard let activity else { return }
    await activity.update(ActivityContent(state: content(input), staleDate: nil))
    loadThumb(for: input)
  }

  func end(_ input: Snapshot?, dismissAfterSec: Double) async {
    latest = nil
    let policy: ActivityUIDismissalPolicy = dismissAfterSec > 0 ? .after(Date().addingTimeInterval(dismissAfterSec)) : .immediate
    let final = input.map { ActivityContent(state: content($0), staleDate: nil) }
    for activity in Activity<WorkoutActivityAttributes>.activities {
      await activity.end(final, dismissalPolicy: policy)
    }
  }

  private func content(_ s: Snapshot) -> WorkoutActivityAttributes.ContentState {
    let thumb = s.thumbKey.flatMap { thumbs[$0] }.flatMap { $0.isEmpty ? nil : $0 }
    return WorkoutActivityAttributes.ContentState(
      title: s.title,
      detail: s.detail,
      phase: s.phase,
      paused: s.paused,
      timerStart: s.timerStart.map { Date(timeIntervalSince1970: $0 / 1000) },
      timerEnd: s.timerEnd.map { Date(timeIntervalSince1970: $0 / 1000) },
      remaining: s.remaining,
      duration: s.duration,
      amount: s.amount,
      unit: s.unit,
      position: s.position,
      total: s.total,
      thumb: thumb
    )
  }

  /// Makes the still for this move in the background, then refreshes the activity if it's still on that move.
  private func loadThumb(for s: Snapshot) {
    guard let key = s.thumbKey, let uri = s.thumbUri, thumbs[key] == nil, !loading.contains(key) else { return }
    loading.insert(key)
    let at = s.thumbAt
    Task {
      let data = await Self.makeThumb(uri: uri, at: at)
      self.loading.remove(key)
      self.thumbs[key] = data ?? Data()
      guard data != nil, let latest = self.latest, latest.thumbKey == key, let activity = self.activity else { return }
      await activity.update(ActivityContent(state: self.content(latest), staleDate: nil))
    }
  }

  /// A square JPEG small enough for ActivityKit (its whole update must stay under 4 KB).
  nonisolated private static func makeThumb(uri: String, at: Double?) async -> Data? {
    guard let url = URL(string: uri) else { return nil }
    var image: CGImage?
    if let at {
      let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
      generator.appliesPreferredTrackTransform = true
      generator.maximumSize = CGSize(width: 320, height: 320)
      generator.requestedTimeToleranceBefore = CMTime(seconds: 0.5, preferredTimescale: 600)
      generator.requestedTimeToleranceAfter = CMTime(seconds: 0.5, preferredTimescale: 600)
      image = (try? await generator.image(at: CMTime(seconds: max(0, at), preferredTimescale: 600)))?.image
    } else if let loaded = try? await URLSession.shared.data(from: url) {
      image = UIImage(data: loaded.0)?.cgImage
    }
    guard let image else { return nil }
    for side in [96.0, 80.0, 64.0] {
      let small = squared(image, side: side)
      for quality in [0.7, 0.5, 0.35, 0.2] {
        if let data = small.jpegData(compressionQuality: quality), data.count <= 2200 {
          return data
        }
      }
    }
    return nil
  }

  /// Centre-crops to a square `side` pixels wide.
  nonisolated private static func squared(_ image: CGImage, side: Double) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let size = CGSize(width: side, height: side)
    let w = Double(image.width), h = Double(image.height)
    let scale = side / min(w, h)
    let drawn = CGSize(width: w * scale, height: h * scale)
    return UIGraphicsImageRenderer(size: size, format: format).image { _ in
      UIImage(cgImage: image).draw(in: CGRect(x: (side - drawn.width) / 2, y: (side - drawn.height) / 2, width: drawn.width, height: drawn.height))
    }
  }
}
