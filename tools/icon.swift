// Draws the app icon and the mark. Build and run: swiftc -O tools/icon.swift -o build/icon && build/icon assets
// The mark: bands that make one swing, like sheets of paper with a soft shadow.
// All positions are in icon units: 1024 for the canvas, with a body from 100 to 924.
import AppKit
import SwiftUI

let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ h: Int, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat(h >> 16 & 255) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: a)
}
func canvas(_ n: Int) -> CGContext {
    CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: srgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
}

/// Draws the bands in icon units, the left one first: down, a quarter turn to the right, a quarter turn down.
func swing(_ c: CGContext, _ bands: [CGColor], _ width: CGFloat) {
    // The bands overlap a little, so no ground shows between them.
    c.setLineWidth(width + 1.5)
    for (i, band) in bands.enumerated() {
        let o = (CGFloat(i) - CGFloat(bands.count - 1) / 2) * width
        c.move(to: CGPoint(x: 306 + o, y: 0))
        c.addArc(center: CGPoint(x: 512, y: 306), radius: 206 - o, startAngle: .pi, endAngle: .pi / 2, clockwise: true)
        c.addArc(center: CGPoint(x: 512, y: 718), radius: 206 + o, startAngle: -.pi / 2, endAngle: 0, clockwise: false)
        c.addLine(to: CGPoint(x: 718 + o, y: 1024))
        c.setStrokeColor(band)
        c.strokePath()
    }
}

func icon(_ n: Int) -> CGImage {
    // macOS puts the body of a small icon on whole pixels: 14 of 16, 26 of 32.
    let body = n == 16 ? 14 : (CGFloat(n) * 824 / 2048).rounded() * 2, px = body / 824, start = (CGFloat(n) - body) / 2
    let c = canvas(n), box = CGRect(x: start, y: start, width: body, height: body)
    // 215 is the corner radius of the macOS 26 system icons, measured on Music.app.
    let shape = RoundedRectangle(cornerRadius: 215 * px, style: .continuous).path(in: box).cgPath

    c.setShadow(offset: CGSize(width: 0, height: -10 * px), blur: 24 * px, color: color(0, 0.32))
    c.beginTransparencyLayer(auxiliaryInfo: nil)
    c.addPath(shape)
    c.clip()
    c.drawLinearGradient(CGGradient(colorsSpace: srgb, colors: [color(0x4A0C1A), color(0x1E060C)] as CFArray, locations: nil)!,
                         start: CGPoint(x: 0, y: box.maxY), end: CGPoint(x: 0, y: box.minY), options: [])
    c.saveGState()
    c.translateBy(x: start - 100 * px, y: CGFloat(n) - start + 100 * px)
    c.scaleBy(x: px, y: -px)
    // A small picture has no room for five bands and their shadows.
    if n > 32 {
        c.setShadow(offset: CGSize(width: -7 * px, height: -5 * px), blur: 22 * px, color: color(0x2A0610, 0.4))
        swing(c, [0xA81A30, 0xD93244, 0xF4655F, 0xFF9A8B, 0xFFD6CB].map { color($0) }, 60)
    } else {
        swing(c, [0xC2253A, 0xF4655F, 0xFFD6CB].map { color($0) }, 110)
    }
    c.restoreGState()
    c.endTransparencyLayer()
    return c.makeImage()!
}

func save(_ image: CGImage, _ path: String) throws {
    try NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}

let out = CommandLine.arguments[1]
let set = FileManager.default.temporaryDirectory.appendingPathComponent("vein-\(getpid()).iconset").path
try FileManager.default.createDirectory(atPath: set, withIntermediateDirectories: true)
for pt in [16, 32, 128, 256, 512] {
    try save(icon(pt), "\(set)/icon_\(pt)x\(pt).png")
    try save(icon(pt * 2), "\(set)/icon_\(pt)x\(pt)@2x.png")
}
let tool = try Process.run(URL(fileURLWithPath: "/usr/bin/iconutil"), arguments: ["-c", "icns", set, "-o", "\(out)/Vein.icns"])
tool.waitUntilExit()
try save(icon(256), "site/img/icon.png")

// The mark alone, white on clear, as large as the body. The app puts it on a tile in the color of the space.
let c = canvas(256)
c.scaleBy(x: 256 / 824, y: -256 / 824)
c.translateBy(x: -100, y: -924)
c.setBlendMode(.copy)
swing(c, [0.35, 0.5, 0.65, 0.82, 1].map { color(0xFFFFFF, $0) }, 60)
// Blood wants straight alpha, so each pixel is full white.
let bytes = UnsafeRawBufferPointer(start: c.data!, count: 256 * 256 * 4)
try Data(bytes.enumerated().map { $0.offset % 4 == 3 ? $0.element : 255 }).write(to: URL(fileURLWithPath: "\(out)/mark.rgba"))
