// Draws the app icon and the mark. Build and run: swiftc -O tools/icon.swift -o build/icon && build/icon assets
// The mark: two veins that flow together in a V, with a light where they meet.
// All positions are in icon units: 1024 for the canvas, with a body from 100 to 924.
import AppKit
import SwiftUI

typealias V2 = SIMD2<Double>
typealias RGB = SIMD3<Double>
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
let white = RGB(1, 1, 1)
func hex(_ h: Int) -> RGB { RGB(Double(h >> 16 & 255), Double(h >> 8 & 255), Double(h & 255)) / 255 }
func mix(_ a: RGB, _ b: RGB, _ t: Double) -> RGB { a + (b - a) * min(max(t, 0), 1) }
func smooth(_ from: Double, _ to: Double, _ x: Double) -> Double { let t = min(max((x - from) / (to - from), 0), 1); return t * t * (3 - 2 * t) }
func length(_ v: V2) -> Double { (v * v).sum().squareRoot() }
func color(_ c: RGB, _ a: Double = 1) -> CGColor { CGColor(srgbRed: c.x, green: c.y, blue: c.z, alpha: a) }

// ---- The veins: two curves with a changing radius

struct Piece { let a: V2, b: V2, ra: Double, rb: Double }
func vein(_ p: [V2], _ r: V2, _ end: Double) -> [Piece] {
    let dots = (0...60).map { i -> (V2, Double) in
        let t = Double(i) / 60, u = 1 - t
        return (p[0] * (u * u * u) + p[1] * (3 * u * u * t) + p[2] * (3 * u * t * t) + p[3] * (t * t * t), r.x * u * u + r.y * 2 * u * t + end * t * t)
    }
    return zip(dots, dots.dropFirst()).map { Piece(a: $0.0, b: $1.0, ra: $0.1, rb: $1.1) }
}
let front = vein([V2(284, 286), V2(320, 474), V2(420, 614), V2(520, 744)], V2(40, 51), 52)
let back = vein([V2(740, 286), V2(716, 446), V2(612, 556), V2(520, 744)], V2(34, 44), 52)
let light = V2(548, 652)

/// Distance to the edge of a vein. Below 0 = inside.
func edge(_ vein: [Piece], _ p: V2, _ fat: Double) -> Double {
    vein.reduce(1e9) { d, s in
        let ab = s.b - s.a, t = min(max(((p - s.a) * ab).sum() / (ab * ab).sum(), 0), 1)
        return min(d, length(p - s.a - ab * t) - (s.ra + (s.rb - s.ra) * t) * fat)
    }
}

/// The color and alpha of the mark at one point. `unit` = icon units in one pixel.
func mark(_ p: V2, _ fat: Double, _ detail: Bool) -> SIMD4<Double> {
    let f = edge(front, p, fat), b = edge(back, p, fat), d = min(f, b)
    if d >= 0 {
        if !detail { return .zero }
        let q = p - V2(0, 16), shadow = 0.45 * smooth(48, -10, min(edge(front, q, fat), edge(back, q, fat)))
        return SIMD4(hex(0x16030A) * shadow, shadow)
    }
    let near = smooth(320, 20, length(p - light))
    var c: RGB
    if f < 0 {
        c = mix(white, hex(0xFFD3DA), smooth(light.y - 60, 830, p.y))
    } else {
        c = mix(hex(0xFF4A66), white, near * 0.92)
        if detail { c = mix(c, hex(0xE8244A), 0.62 * smooth(34, 0, f)) }
    }
    if detail {
        c = mix(c, white, smooth(120, 10, length(p - light)))
        let vein = f < 0 ? front : back, at = edge(vein, p, fat)
        let slope = V2(edge(vein, p + V2(1, 0), fat) - at, edge(vein, p + V2(0, 1), fat) - at)
        let lit = (slope * V2(-0.6, -0.8)).sum()
        c = mix(c, white, smooth(-14, -2, at) * max(lit, 0) * 0.85)
        c = mix(c, hex(0xB8143A), smooth(-40, 0, at) * max(-lit, 0) * 0.34)
    }
    return SIMD4(c, 1)
}

/// Runs `shade` for each pixel, with `fine` x `fine` samples. The result has premultiplied alpha.
func raster(_ n: Int, _ fine: Int, _ shade: @escaping (V2) -> SIMD4<Double>) -> (CGImage, Data) {
    var bytes = [UInt8](repeating: 0, count: n * n * 4)
    bytes.withUnsafeMutableBufferPointer { out in
        nonisolated(unsafe) let out = out
        DispatchQueue.concurrentPerform(iterations: n) { y in
            for x in 0..<n {
                var sum = SIMD4<Double>.zero
                for k in 0..<fine * fine {
                    let v = shade(V2(Double(x) + (Double(k % fine) + 0.5) / Double(fine), Double(y) + (Double(k / fine) + 0.5) / Double(fine)))
                    sum += SIMD4(v.x * v.w, v.y * v.w, v.z * v.w, v.w)
                }
                for i in 0..<4 { out[(y * n + x) * 4 + i] = UInt8(min(max(sum[i] / Double(fine * fine), 0), 1) * 255 + 0.5) }
            }
        }
    }
    let data = Data(bytes)
    return (CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: n * 4, space: srgb,
                    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: CGDataProvider(data: data as CFData)!,
                    decode: nil, shouldInterpolate: false, intent: .defaultIntent)!, data)
}

// ---- The icon

func gradient(_ stops: [(RGB, Double, CGFloat)]) -> CGGradient {
    CGGradient(colorsSpace: srgb, colors: stops.map { color($0.0, $0.1) } as CFArray, locations: stops.map(\.2))!
}

func icon(_ n: Int) -> CGImage {
    // macOS puts the body of a small icon on whole pixels: 14 of 16, 26 of 32.
    let body = n == 16 ? 14 : (Double(n) * 824 / 2048).rounded() * 2, unit = 824 / body, start = (Double(n) - body) / 2
    let detail = n > 32, fat = n <= 16 ? 1.5 : n <= 32 ? 1.22 : 1
    let c = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    func place(_ p: V2) -> CGPoint { CGPoint(x: start + (p.x - 100) / unit, y: Double(n) - start - (p.y - 100) / unit) }
    let box = CGRect(x: start, y: start, width: body, height: body)
    // 215 is the corner radius of the macOS 26 system icons, measured on Music.app.
    let shape = RoundedRectangle(cornerRadius: 215 / unit, style: .continuous).path(in: box).cgPath

    c.setShadow(offset: CGSize(width: 0, height: -10 / unit), blur: 24 / unit, color: color(.zero, 0.32))
    c.beginTransparencyLayer(auxiliaryInfo: nil)
    c.addPath(shape)
    c.clip()
    c.drawLinearGradient(gradient([(hex(0xA31230), 1, 0), (hex(0x4F0A1B), 1, 0.52), (hex(0x0F0407), 1, 1)]),
                         start: place(V2(512, 100)), end: place(V2(512, 924)), options: [])
    c.drawRadialGradient(gradient([(hex(0xFF3B58), 0.62, 0), (hex(0xD8183E), 0.26, 0.38), (hex(0xC8143A), 0, 1)]),
                         startCenter: place(light), startRadius: 0, endCenter: place(light), endRadius: 340 / unit, options: [])
    c.draw(raster(n, n >= 512 ? 3 : 6) { mark(V2(100, 100) + ($0 - start) * unit, fat, detail) }.0, in: CGRect(x: 0, y: 0, width: n, height: n))
    if detail {
        // The edge of the glass: bright at the top left and at the bottom right, as on the system icons.
        let hole = CGMutablePath()
        hole.addRect(box.insetBy(dx: -99, dy: -99))
        hole.addPath(shape)
        for (side, strength) in [(1.0, 0.42), (-1.0, 0.24)] {
            c.setShadow(offset: CGSize(width: side * 7 / unit, height: -side * 7 / unit), blur: 18 / unit, color: color(hex(0xFFB3BE), strength))
            c.addPath(hole)
            c.fillPath(using: .evenOdd)
        }
    }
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

// The mark alone, white on clear. The second vein is weaker and gets full strength at the light.
let (image, bytes) = raster(256, 6) { q in
    let p = V2(512, 526) + (q - 128) * 2.3, f = edge(front, p, 1), b = edge(back, p, 1)
    if f < 0 { return SIMD4(white, 1) }
    return b < 0 ? SIMD4(white, (0.55 + 0.45 * smooth(320, 20, length(p - light))) * (1 - 0.35 * smooth(26, 0, f))) : .zero
}
try save(image, "\(out)/mark.png")
// Blood wants straight alpha, so each pixel is full white.
try Data(bytes.enumerated().map { $0.offset % 4 == 3 ? $0.element : 255 }).write(to: URL(fileURLWithPath: "\(out)/mark.rgba"))
