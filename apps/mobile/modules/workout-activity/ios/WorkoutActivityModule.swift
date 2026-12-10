import ActivityKit
import AVFoundation
import CallKit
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
  @Field var muted: Bool = false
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
private let actionNotification = Notification.Name("wodstashWorkoutActivityAction")

/// Where the silent keep-alive player is started and stopped (off the main thread; one at a time).
private let keepAliveQueue = DispatchQueue(label: "app.wodapp.keepalive", qos: .userInitiated)

/// Starts, updates and ends the workout Live Activity, and passes its button taps to JavaScript.
public class WorkoutActivityModule: Module {
  private var observer: NSObjectProtocol?
  private var interruptionObserver: NSObjectProtocol?
  private let calls = CXCallObserver()
  private lazy var callDelegate = CallDelegate { [weak self] inCall in self?.callChanged(inCall) }
  private var inCall = false
  private var silentPlayer: AVAudioPlayer?

  public func definition() -> ModuleDefinition {
    Name("WorkoutActivity")

    Events("onAction")

    OnCreate {
      self.observer = NotificationCenter.default.addObserver(forName: actionNotification, object: nil, queue: .main) { [weak self] note in
        guard let action = note.userInfo?["action"] as? String else { return }
        self?.sendEvent("onAction", ["action": action])
      }
      // A phone or FaceTime call pauses the workout. The Live Activity is frozen here, natively,
      // because iOS may suspend the app (and its JavaScript) as soon as the call takes the audio.
      self.calls.setDelegate(self.callDelegate, queue: .main)
      // When iOS hands the audio back (call over, Siri done ...), the player restarts its background audio.
      self.interruptionObserver = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
        self?.sendEvent("onAction", ["action": "audioBack"])
      }
    }

    OnDestroy {
      for o in [self.observer, self.interruptionObserver].compactMap({ $0 }) {
        NotificationCenter.default.removeObserver(o)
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

    // Background keep-alive: a native, looping, silent player. iOS only keeps a backgrounded app
    // running while it plays audio; this one doesn't depend on loading a file (or Metro), so the
    // workout's timers, sounds and the Live Activity keep going with the app closed or locked.
    //
    // Runs on its own serial queue, never the main thread: activating the audio session and
    // preparing a player can block for a while (longer while other audio is starting), and on the
    // main thread that froze the player screen and broke up the countdown sounds. Xcode flags it
    // as an "AVAudioSession hang risk".
    AsyncFunction("setKeepAlive") { (on: Bool) in
      keepAliveQueue.async {
        if on {
          if self.silentPlayer == nil {
            self.silentPlayer = try? AVAudioPlayer(data: silentWav())
            self.silentPlayer?.numberOfLoops = -1
            self.silentPlayer?.prepareToPlay()
          }
          try? AVAudioSession.sharedInstance().setActive(true)
          self.silentPlayer?.play()
        } else {
          self.silentPlayer?.stop()
        }
      }
    }

    AsyncFunction("end") { (state: ActivityStateInput?, dismissAfterSec: Double) async in
      if #available(iOS 17.0, *) {
        await WorkoutActivityController.shared.end(state.map(Snapshot.init), dismissAfterSec: dismissAfterSec)
      }
    }
  }

  private func callChanged(_ nowInCall: Bool) {
    guard nowInCall != inCall else { return }
    inCall = nowInCall
    if nowInCall {
      if #available(iOS 17.0, *) {
        Task { @MainActor in await WorkoutActivityController.shared.freeze() }
      }
      sendEvent("onAction", ["action": "callStarted"])
    } else {
      sendEvent("onAction", ["action": "callEnded"])
    }
  }
}

/// One second of silence as a 16-bit mono WAV, built in memory.
private func silentWav(sampleRate: UInt32 = 8000) -> Data {
  let samples = Data(count: Int(sampleRate) * 2)
  var d = Data()
  func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
  func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
  d.append(contentsOf: Array("RIFF".utf8)); u32(36 + UInt32(samples.count))
  d.append(contentsOf: Array("WAVE".utf8))
  d.append(contentsOf: Array("fmt ".utf8)); u32(16); u16(1); u16(1); u32(sampleRate); u32(sampleRate * 2); u16(2); u16(16)
  d.append(contentsOf: Array("data".utf8)); u32(UInt32(samples.count))
  d.append(samples)
  return d
}

/// Reports whether any call (ringing, dialling or connected) is going on.
final class CallDelegate: NSObject, CXCallObserverDelegate {
  private let onChange: (Bool) -> Void

  init(_ onChange: @escaping (Bool) -> Void) {
    self.onChange = onChange
  }

  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    onChange(callObserver.calls.contains { !$0.hasEnded })
  }
}

/// A plain copy of ActivityStateInput that can cross into async work.
struct Snapshot: Sendable {
  var title: String
  var detail: String
  var phase: String
  var paused: Bool
  var muted: Bool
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
    muted = s.muted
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

private let maxThumbBytes = 1000

@available(iOS 17.0, *)
@MainActor
final class WorkoutActivityController {
  static let shared = WorkoutActivityController()

  /// Stills already made, by source + time. Empty data = that source failed; don't retry it.
  private var thumbs: [String: Data] = [:]
  private var loading: Set<String> = []
  private var latest: Snapshot?
  private var starting = false
  private var flushing = false
  private var dirty = false
  private var retries = 0
  private var verifyTask: Task<Void, Never>?

  private var activity: Activity<WorkoutActivityAttributes>? {
    Activity<WorkoutActivityAttributes>.activities.first { $0.activityState == .active || $0.activityState == .stale }
  }

  func start(workoutTitle: String, coach: String, input: Snapshot) async {
    // One workout at a time: anything left over (a crash, an old session) goes first.
    latest = input
    starting = true
    defer { starting = false }
    for old in Activity<WorkoutActivityAttributes>.activities {
      await old.end(nil, dismissalPolicy: .immediate)
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled, let now = latest else { return }
    let attributes = WorkoutActivityAttributes(workoutTitle: workoutTitle, coach: coach)
    do {
      // Whatever the player sent while the old ones were closing (latest), not the first snapshot.
      _ = try Activity.request(attributes: attributes, content: ActivityContent(state: content(now), staleDate: nil), pushType: nil)
    } catch {
      return
    }
    loadThumb(for: now)
  }

  func update(_ input: Snapshot) async {
    latest = input
    retries = 0
    push()
    loadThumb(for: input)
  }

  /// Sends `latest` to the Live Activity, one update at a time.
  ///
  /// Updates used to be fired independently, so two could be in flight at once and ActivityKit
  /// could apply them out of order: the previous step's update (or a still that finished loading
  /// for it) landing after the new step's left the Lock Screen stuck one step behind while the
  /// sounds moved on. Now a single loop sends whatever is newest once the last send is done.
  private func push() {
    dirty = true
    guard !flushing else { return }
    flushing = true
    Task {
      while dirty {
        dirty = false
        // Still starting: start() sends the latest snapshot when it's ready.
        guard !starting, let s = latest, let activity else { break }
        await activity.update(ActivityContent(state: content(s), staleDate: nil))
      }
      flushing = false
      verifySoon()
    }
  }

  /// A couple of seconds after the last send, checks the Live Activity really shows the latest
  /// state and sends it again if not (up to 3 times per change).
  private func verifySoon() {
    verifyTask?.cancel()
    verifyTask = Task {
      try? await Task.sleep(nanoseconds: 2_000_000_000)
      guard !Task.isCancelled, !flushing, let s = latest, let activity, retries < 3 else { return }
      if activity.content.state != content(s) {
        retries += 1
        push()
      }
    }
  }

  /// Shows the current timer as paused right away (a call came in); the player confirms it when it runs.
  func freeze() async {
    guard var s = latest, !s.paused else { return }
    s.paused = true
    if let end = s.timerEnd {
      let start = s.timerStart ?? end
      s.remaining = max(0, end / 1000 - Date().timeIntervalSince1970)
      s.duration = max(0, (end - start) / 1000)
      s.timerStart = nil
      s.timerEnd = nil
    }
    latest = s
    push()
  }

  func end(_ input: Snapshot?, dismissAfterSec: Double) async {
    latest = nil
    dirty = false
    verifyTask?.cancel()
    let policy: ActivityUIDismissalPolicy = dismissAfterSec > 0 ? .after(Date().addingTimeInterval(dismissAfterSec)) : .immediate
    let final = input.map { ActivityContent(state: content($0), staleDate: nil) }
    for activity in Activity<WorkoutActivityAttributes>.activities {
      await activity.end(final, dismissalPolicy: policy)
    }
  }

  private func content(_ s: Snapshot) -> WorkoutActivityAttributes.ContentState {
    let thumb = s.thumbKey.flatMap { thumbs[$0] }.flatMap { $0.isEmpty ? nil : $0 }
    var state = WorkoutActivityAttributes.ContentState(
      title: s.title,
      detail: s.detail,
      phase: s.phase,
      paused: s.paused,
      muted: s.muted,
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
    // ActivityKit drops an update over 4 KB without a word, which would freeze the island.
    // Long names plus the still can get close, so the still goes first.
    if state.thumb != nil, ((try? JSONEncoder().encode(state))?.count ?? 0) > 3000 {
      state.thumb = nil
    }
    return state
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
      // Through the same queue as everything else, so it can't land on top of a newer step.
      guard data != nil, self.latest?.thumbKey == key else { return }
      self.push()
    }
  }

  /// A square JPEG small enough for ActivityKit. Its whole update must stay under 4 KB *after*
  /// base64 encoding, and an oversized update is silently dropped (the island then stops changing),
  /// so the still is kept to about 1.2 KB.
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
    for side in [72.0, 60.0, 48.0] {
      let small = squared(image, side: side)
      for quality in [0.6, 0.45, 0.3, 0.2] {
        if let data = small.jpegData(compressionQuality: quality), data.count <= maxThumbBytes {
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
