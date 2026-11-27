import CoreGraphics
import Foundation
import Vision

func hasWindow(process: Int) -> Bool {
    guard let windows = CGWindowListCopyWindowInfo(
        [.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID
    ) as? [[String: Any]] else {
        return false
    }

    return windows.contains { window in
        let owner = window[kCGWindowOwnerPID as String] as? NSNumber
        let layer = window[kCGWindowLayer as String] as? NSNumber
        let bounds = window[kCGWindowBounds as String] as? [String: NSNumber]
        return owner?.intValue == process
            && layer?.intValue == 0
            && (bounds?["Width"]?.doubleValue ?? 0) >= 320
            && (bounds?["Height"]?.doubleValue ?? 0) >= 240
    }
}

func hasSignInScreen(path: String) throws -> Bool {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    try VNImageRequestHandler(url: URL(fileURLWithPath: path)).perform([request])
    let text = request.results?
        .compactMap { $0.topCandidates(1).first?.string.lowercased() }
        .joined(separator: " ") ?? ""
    return text.contains("almostflow") && text.contains("sign in") && text.contains("password")
}

guard CommandLine.arguments.count == 3 else {
    exit(2)
}

let argument = CommandLine.arguments[2]
switch CommandLine.arguments[1] {
case "window":
    guard let pid = Int(argument), hasWindow(process: pid) else { exit(1) }
case "screenshot":
    guard (try? hasSignInScreen(path: argument)) == true else { exit(1) }
default:
    exit(2)
}

