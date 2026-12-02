import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// The Tickle Live Activity — mirrors Home's live card (design_handoff_tickle_home_7, "Live
// Activity"): title, plan + time meta, a countdown, a progress bar in the plan colour, and Done
// (iOS 17+).
//
// The app can only update this while it's running, so every phase change that has to happen with
// the app closed rides on `staleDate` (set in TickleLiveActivityController): iOS re-renders the
// activity with `context.isStale == true` once it passes. Upcoming → stale means the task has
// started; live → stale means it has run past its end.

private let overtimeRed = Color(hex: "#C24A57")

/// Light/dark colours (2026-11-14 redesign, user's mock-up). The Lock Screen follows the phone's
/// appearance; the Dynamic Island is always black, so it always uses the dark set.
private struct LAPalette {
  let text: Color
  let muted: Color
  let countdown: Color
  let bar: Color
  let track: Color
  let background: Color
  let pillBg: Color
  let pillBorder: Color

  static func of(_ scheme: ColorScheme) -> LAPalette {
    scheme == .dark
      ? LAPalette(
        text: .white, muted: Color.white.opacity(0.6), countdown: Color(hex: "#6FD08C"), bar: Color(hex: "#6FD08C"),
        track: Color.white.opacity(0.16), background: Color(hex: "#1C1D22"), pillBg: Color.white.opacity(0.12),
        pillBorder: Color.white.opacity(0.22))
      : LAPalette(
        text: Color(hex: "#10203A"), muted: Color(hex: "#10203A").opacity(0.55), countdown: Color(hex: "#2F7A4E"),
        bar: Color(hex: "#3F9A63"), track: Color(hex: "#10203A").opacity(0.1), background: Color(hex: "#F4F2F8"),
        pillBg: .white, pillBorder: Color(hex: "#10203A").opacity(0.14))
  }

  /// The same palette with the progress bar in the user's theme colour (azure by default).
  func withBar(_ hex: String?, dark: Bool) -> LAPalette {
    LAPalette(
      text: text, muted: muted, countdown: countdown, bar: Color(hex: hex ?? (dark ? "#4C9AFB" : "#1B76E8")), track: track,
      background: background, pillBg: pillBg, pillBorder: pillBorder)
  }
}

private enum Mode {
  case upcoming, live, overtime, due
}

@available(iOS 16.2, *)
private func mode(_ context: ActivityViewContext<TickleActivityAttributes>) -> Mode {
  let state = context.state
  if state.phase == "upcoming" {
    if !context.isStale { return .upcoming }
    return state.end == nil ? .due : .live
  }
  return context.isStale ? .overtime : .live
}

private func hhmm(_ date: Date) -> String {
  let f = DateFormatter()
  f.dateFormat = "HH:mm"
  return f.string(from: date)
}

/// How long the countdown may still have to run, from the last update — decides whether the
/// countdown can reach hours ("1:05:00") or days.
@available(iOS 16.2, *)
private func remainingSpan(_ context: ActivityViewContext<TickleActivityAttributes>) -> TimeInterval {
  let state = context.state
  switch mode(context) {
  case .upcoming: return state.start.timeIntervalSince(state.updatedAt)
  case .live: return (state.end ?? state.start).timeIntervalSince(max(state.updatedAt, state.start))
  case .overtime, .due: return 0
  }
}

private func dayMonth(_ date: Date) -> String {
  let f = DateFormatter()
  f.setLocalizedDateFormatFromTemplate("d MMM")
  return f.string(from: date)
}

@available(iOS 16.2, *)
private struct Countdown: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  let size: CGFloat
  let palette: LAPalette

  var body: some View {
    let state = context.state
    let color = palette.countdown
    // A timer can't shrink to fit (minimumScaleFactor doesn't apply to it), so the font steps
    // down when the countdown can show hours. Past a day it would read "102:00:00", so a
    // multi-day plan shows its end date instead.
    let span = remainingSpan(context)
    let fontSize = span >= 3600 ? size * 0.78 : size
    Group {
      switch mode(context) {
      case .upcoming:
        Text(timerInterval: min(state.updatedAt, state.start)...state.start, countsDown: true)
          .foregroundColor(color)
      case .live:
        if let end = state.end, state.start < end {
          if span >= 86_400 {
            Text(dayMonth(end)).foregroundColor(color)
          } else {
            Text(timerInterval: state.start...end, countsDown: true).foregroundColor(color)
          }
        } else {
          Text(TickleL10n.now).foregroundColor(color)
        }
      case .overtime:
        // `.timer` counts up once its date has passed — that's the overtime clock.
        (Text("+") + Text(state.end ?? state.start, style: .timer)).foregroundColor(overtimeRed)
      case .due:
        Text(TickleL10n.now).foregroundColor(color)
      }
    }
    .font(.anuphan(size: fontSize, weight: .bold).monospacedDigit())
    .multilineTextAlignment(.trailing)
    .lineLimit(1)
    .minimumScaleFactor(0.7)
  }
}

/// The timer bar's filled part only, as an opaque white shape: the translucent track is removed by
/// thresholding. `reversed` gives the unfilled part instead, so its rounded end faces left.
@available(iOS 16.2, *)
private struct FillMask: View {
  let range: ClosedRange<Date>
  var reversed = false

  var body: some View {
    ZStack {
      Color.black
      ProgressView(timerInterval: range, countsDown: reversed, label: { EmptyView() }, currentValueLabel: { EmptyView() })
        .progressViewStyle(.linear)
        .tint(.white)
        .scaleEffect(x: reversed ? -1 : 1, y: 1)
    }
    .compositingGroup()
    .contrast(3)
    .luminanceToAlpha()
  }
}

/// A dot riding the head of the progress bar (user, 2026-12-02). In a Live Activity only system
/// timer views move on their own — anything positioned in code stays put until the app pushes an
/// update — so the dot is cut out of timer bars: the fill's rounded end (fill minus the fill shifted
/// one radius) plus the remainder's rounded start shifted onto the same centre is a 4 pt circle,
/// which a blur and a hard threshold grow, still round, to `size`.
@available(iOS 16.2, *)
private struct HeadDot: View {
  let range: ClosedRange<Date>
  let color: Color
  let size: CGFloat

  var body: some View {
    let r: CGFloat = 2  // the system linear bar is 4 pt tall
    let core = ZStack {
      ZStack {
        FillMask(range: range)
        FillMask(range: range).offset(x: -r).blendMode(.destinationOut)
      }
      .compositingGroup()
      ZStack {
        FillMask(range: range, reversed: true).offset(x: -2 * r)
        FillMask(range: range, reversed: true).offset(x: -r).blendMode(.destinationOut)
      }
      .compositingGroup()
    }
    .offset(x: r)
    return color
      .mask(
        ZStack {
          Color.black
          Color.white.mask(core).blur(radius: size * 0.2)
        }
        .compositingGroup()
        .brightness(0.42)
        .contrast(40)
        .luminanceToAlpha()
      )
      .frame(height: size)
  }
}

@available(iOS 16.2, *)
private struct ProgressBar: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  let palette: LAPalette

  var body: some View {
    let state = context.state
    switch mode(context) {
    case .live:
      if let end = state.end, state.start < end {
        timerBar(state.start...end)
      } else {
        bar(fill: 1)
      }
    case .upcoming:
      // Fills from when the countdown appeared (the plan's lead time) to the start, so the bar
      // moves along with the countdown. Older builds don't send windowStart: assume an hour.
      let from = min(state.windowStart ?? state.start.addingTimeInterval(-3600), state.start.addingTimeInterval(-60))
      timerBar(from...state.start)
    case .overtime, .due:
      bar(fill: 1)
    }
  }

  private func timerBar(_ range: ClosedRange<Date>) -> some View {
    ZStack {
      ProgressView(timerInterval: range, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
        .progressViewStyle(.linear)
        .tint(palette.bar)
      HeadDot(range: range, color: palette.bar, size: 12)
    }
    .frame(height: 12)
  }

  private func bar(fill: CGFloat) -> some View {
    GeometryReader { geo in
      ZStack(alignment: .leading) {
        Capsule().fill(palette.track)
        Capsule().fill(palette.bar).frame(width: max(8, geo.size.width * fill))
      }
    }
    .frame(height: 6)
  }
}

@available(iOS 16.2, *)
private struct Meta: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  let palette: LAPalette
  var size: CGFloat = 14

  var body: some View {
    let a = context.attributes
    let state = context.state
    let detail: String = {
      switch mode(context) {
      case .upcoming: return TickleL10n.starts(hhmm(state.start))
      case .live, .overtime: return state.end.map { TickleL10n.ends(hhmm($0)) } ?? TickleL10n.nowLower
      case .due: return TickleL10n.reminder(hhmm(state.start))
      }
    }()
    let line = a.groupName.map { "\($0) · \(detail)" } ?? detail
    return Text(line.prefix(1).uppercased() + line.dropFirst())
      .font(.anuphan(size: size, weight: .medium))
      .foregroundColor(palette.muted)
      .lineLimit(1)
  }
}

/// A rectangle with one corner radius for the top corners and another for the bottom ones
/// (UnevenRoundedRectangle is iOS 17+).
private struct RoundedCorners: Shape {
  let top: CGFloat
  let bottom: CGFloat

  func path(in r: CGRect) -> Path {
    let t = min(top, r.width / 2, r.height / 2), b = min(bottom, r.width / 2, r.height / 2)
    var p = Path()
    p.move(to: CGPoint(x: r.minX + t, y: r.minY))
    p.addLine(to: CGPoint(x: r.maxX - t, y: r.minY))
    p.addArc(center: CGPoint(x: r.maxX - t, y: r.minY + t), radius: t, startAngle: .degrees(-90), endAngle: .degrees(0), clockwise: false)
    p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - b))
    p.addArc(center: CGPoint(x: r.maxX - b, y: r.maxY - b), radius: b, startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
    p.addLine(to: CGPoint(x: r.minX + b, y: r.maxY))
    p.addArc(center: CGPoint(x: r.minX + b, y: r.maxY - b), radius: b, startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
    p.addLine(to: CGPoint(x: r.minX, y: r.minY + t))
    p.addArc(center: CGPoint(x: r.minX + t, y: r.minY + t), radius: t, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
    p.closeSubpath()
    return p
  }
}

/// The lower half of a circle: the mascot's smile, as on the app icon.
private struct Smile: Shape {
  func path(in r: CGRect) -> Path {
    var p = Path()
    p.move(to: CGPoint(x: r.minX, y: r.minY))
    p.addArc(center: CGPoint(x: r.midX, y: r.minY), radius: r.width / 2, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: true)
    p.closeSubpath()
    return p
  }
}

/// The Tickle mascot (src/components/tickle.tsx: same geometry, body gradient and ink eyes) with the
/// app icon's smile. It can't float here: a Live Activity only animates when its content changes. Its bubble takes the mood colour: azure while
/// counting down, green while running, amber when due or over time.
@available(iOS 16.2, *)
private struct Mascot: View {
  let size: CGFloat
  let bubble: Color

  var body: some View {
    let u = size / 34
    let bodyW = 27 * u, bodyH = 23 * u
    let eye = 5 * u
    let ink = Color(hex: "#10203A")
    ZStack(alignment: .topLeading) {
      ZStack(alignment: .topLeading) {
        RoundedCorners(top: 14 * u, bottom: 12 * u)
        .fill(LinearGradient(colors: [Color(hex: "#E3F0FE"), Color(hex: "#B9D8FA")], startPoint: UnitPoint(x: 0.05, y: 0), endPoint: UnitPoint(x: 0.95, y: 1)))
        .frame(width: bodyW, height: bodyH)
        Circle().fill(ink).frame(width: eye, height: eye).offset(x: 7 * u, y: 9 * u)
        Circle().fill(ink).frame(width: eye, height: eye).offset(x: 16 * u, y: 9 * u)
        Smile().fill(ink.opacity(0.75)).frame(width: 6 * u, height: 3 * u).offset(x: 10.5 * u, y: 15 * u)
      }
      .offset(x: 2 * u, y: 10 * u)
      Circle().fill(bubble).frame(width: 7 * u, height: 7 * u).offset(x: 24 * u, y: 2 * u)
    }
    .frame(width: size, height: size, alignment: .topLeading)
  }
}

/// The mascot's bubble: the theme colour while counting down (as Home's idle Tickle), green from
/// the moment it's time and all through the session (user, 2026-12-02).
@available(iOS 16.2, *)
private func moodColor(_ context: ActivityViewContext<TickleActivityAttributes>, dark: Bool) -> Color {
  switch mode(context) {
  case .upcoming: return Color(hex: (dark ? context.state.accentDarkHex : context.state.accentHex) ?? (dark ? "#4C9AFB" : "#1B76E8"))
  case .live, .overtime, .due: return Color(hex: "#4FC98A")
  }
}

/// The plan's icon in white on a solid plan-colour tile (rounded square on the Lock Screen, circle
/// in the Dynamic Island), as in the 2026-11-14 mock-up. A plan without an icon gets the Tickle
/// mascot instead of a tile (user, 2026-12-02).
@available(iOS 16.2, *)
private struct PlanIconTile: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  let size: CGFloat
  var circle = false
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let a = context.attributes
    if let id = a.iconId, UIImage(named: "planicon-\(id)") != nil {
      tile(id)
    } else {
      Mascot(size: size, bubble: moodColor(context, dark: circle || scheme == .dark))
    }
  }

  private func tile(_ id: String) -> some View {
    let a = context.attributes
    return ZStack {
      if circle {
        Circle().fill(Color(hex: a.baseHex))
      } else {
        RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).fill(Color(hex: a.baseHex))
      }
      Image("planicon-\(id)")
        .renderingMode(.template)
        .resizable()
        .scaledToFit()
        .foregroundColor(.white)
        .frame(width: size * 0.52, height: size * 0.52)
    }
    .frame(width: size, height: size)
  }
}

@available(iOS 16.2, *)
private struct Actions: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  let palette: LAPalette

  var body: some View {
    if #available(iOS 17.0, *) {
      let a = context.attributes
      HStack(spacing: 14) {
        Spacer(minLength: 0)
        // "+10 min" was here; removed 2026-11-09 (user's call, same as Home on 10-22).
        // ExtendTickleTaskIntent and the app's 'extend' handling stay so taps from older builds still work.
        Button(intent: CompleteTickleTaskIntent(planId: a.planId)) {
          Text(TickleL10n.done)
            .font(.anuphan(size: 13, weight: .semibold))
            .foregroundColor(palette.text)
            .padding(.horizontal, 14)
            .frame(height: 28)
            .background(Capsule().fill(palette.pillBg))
            .overlay(Capsule().stroke(palette.pillBorder, lineWidth: 1))
        }
        .buttonStyle(.plain)
      }
    }
  }
}

/// 20 pt for names up to ~30 characters, then smaller so longer names still fit whole in about two
/// to three lines of the ~150 pt title column; 11 pt at the least (about 80 characters).
private func titleSize(_ title: String) -> CGFloat {
  min(20, max(11, 600 / CGFloat(max(title.count, 1))))
}

/// The plan row shared by the Lock Screen and the expanded Dynamic Island: icon, bold name with
/// the time line under it, and a large countdown on the right.
@available(iOS 16.2, *)
private struct PlanRow: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  let palette: LAPalette
  let iconSize: CGFloat
  let circleIcon: Bool

  var body: some View {
    HStack(alignment: .center, spacing: 14) {
      PlanIconTile(context: context, size: iconSize, circle: circleIcon)
      VStack(alignment: .leading, spacing: 1) {
        // The whole name shows (user, 2026-12-02): the font steps down with the name's length and it
        // wraps to up to three lines. Sized from the length because minimumScaleFactor here only
        // shrinks the text onto one line (the row offers one line's height).
        Text(context.attributes.title)
          .font(.anuphan(size: titleSize(context.attributes.title), weight: .bold))
          .foregroundColor(palette.text)
          .lineLimit(3)
          .fixedSize(horizontal: false, vertical: true)
        Meta(context: context, palette: palette)
      }
      Spacer(minLength: 8)
      // A fixed slot sized for "59:59" / "+12:34" at 36 pt (and "1:05:00" at the smaller size), so
      // the timer never gets squeezed into "26…" and the name keeps the rest.
      Countdown(context: context, size: 36, palette: palette)
        .frame(width: 86, alignment: .trailing)
        .layoutPriority(1)
    }
  }
}

/// Lock Screen / banner. Reads the phone's appearance so it switches with light and dark mode.
@available(iOS 16.2, *)
private struct LockScreenView: View {
  let context: ActivityViewContext<TickleActivityAttributes>
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let state = context.state
    let palette = LAPalette.of(scheme).withBar(scheme == .dark ? state.accentDarkHex : state.accentHex, dark: scheme == .dark)
    VStack(alignment: .leading, spacing: 14) {
      PlanRow(context: context, palette: palette, iconSize: 48, circleIcon: false)
      ProgressBar(context: context, palette: palette)
      Actions(context: context, palette: palette)
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 16)
    .activityBackgroundTint(palette.background)
    .activitySystemActionForegroundColor(palette.text)
  }
}

@available(iOS 16.2, *)
struct TickleLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: TickleActivityAttributes.self) { context in
      LockScreenView(context: context)
        .widgetURL(URL(string: "tickle://"))
    } dynamicIsland: { context in
      let palette = LAPalette.of(.dark).withBar(context.state.accentDarkHex, dark: true)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.bottom) {
          // One full-width row under the camera, like the mock-up, instead of splitting the
          // name and countdown into the narrow leading/trailing regions.
          VStack(alignment: .leading, spacing: 12) {
            PlanRow(context: context, palette: palette, iconSize: 48, circleIcon: true)
            ProgressBar(context: context, palette: palette)
            Actions(context: context, palette: palette)
          }
          .padding(.horizontal, 6)
          .padding(.bottom, 4)
        }
      } compactLeading: {
        // Compact island: plan icon + countdown (2026-11-14 mock-up; it was empty from 2026-10-10).
        PlanIconTile(context: context, size: 24, circle: true)
      } compactTrailing: {
        Countdown(context: context, size: 15, palette: palette)
          .frame(maxWidth: 52, alignment: .trailing)
      } minimal: {
        PlanIconTile(context: context, size: 24, circle: true)
      }
      .widgetURL(URL(string: "tickle://"))
      .keylineTint(Color(hex: context.attributes.baseHex))
    }
  }
}
