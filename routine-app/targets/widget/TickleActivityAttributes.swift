import ActivityKit
import Foundation

// KEEP IN SYNC with modules/tickle-live-activity/ios/TickleActivityAttributes.swift. ActivityKit matches the app's
// and the widget extension's attributes by type name + Codable shape, and the widget can't link
// this pod, so the struct is declared once per side.
@available(iOS 16.1, *)
public struct TickleActivityAttributes: ActivityAttributes, Hashable {
  public struct ContentState: Codable, Hashable {
    /// "upcoming" (counting down to start) or "live" (running, counting down to end).
    public var phase: String
    public var start: Date
    /// nil for a point reminder.
    public var end: Date?
    public var updatedAt: Date
    /// When the countdown began: the plan's start minus its Live Activity lead time (15 min to
    /// 6 h). Optional so states encoded by older builds still decode; nil = an hour before start.
    public var windowStart: Date? = nil
    /// The user's theme colour (Profile > Settings > Theme colour) for light and dark — the progress
    /// bar and its dot follow it. In the state, not the attributes, so a theme change updates the
    /// running activity. nil (older builds) = azure.
    public var accentHex: String? = nil
    public var accentDarkHex: String? = nil
  }

  public var planId: String
  public var title: String
  public var groupName: String?
  /// A plan icon id (src/utils/plan-icons.ts); the widget draws asset "planicon-<id>". nil = no icon.
  public var iconId: String?
  /// Plan colours, precomputed in JS (src/components/home/tokens.ts planPalette) so the Live
  /// Activity uses exactly the Home screen's colours.
  public var baseHex: String
  public var textHex: String
  public var tintHex: String
  public var trackHex: String
  public var pillBorderHex: String
  public var pillTextHex: String
}
