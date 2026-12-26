// Makes small square headshots: swift tools/crop-faces.swift <season folder>...
// Reads <folder>/images/*.jpg and writes <folder>/faces/*.jpg.
// Finds where the face is with Apple's Vision framework, on this Mac only.
import AppKit
import Vision

let size = 120
for folder in CommandLine.arguments.dropFirst() {
  let root = URL(fileURLWithPath: folder)
  let output = root.appendingPathComponent("faces")
  try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
  let files = try FileManager.default.contentsOfDirectory(at: root.appendingPathComponent("images"), includingPropertiesForKeys: nil)
  for file in files where file.pathExtension == "jpg" {
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fatalError("cannot read \(file.path)") }
    let width = CGFloat(image.width), height = CGFloat(image.height)
    let request = VNDetectFaceRectanglesRequest()
    try VNImageRequestHandler(cgImage: image).perform([request])
    // Without a face, use the top of the photo.
    var side = min(width, height), x = (width - side) / 2, y: CGFloat = 0
    if let face = request.results?.max(by: { $0.boundingBox.width < $1.boundingBox.width })?.boundingBox {
      side = min(face.height * height * 1.75, width, height)
      x = min(max(face.midX * width - side / 2, 0), width - side)
      // Vision measures from the bottom. Sit slightly high, to keep the hair in.
      y = min(max((1 - face.midY) * height - side * 0.54, 0), height - side)
    } else {
      print("no face found: \(file.path)")
    }
    let crop = image.cropping(to: CGRect(x: x, y: y, width: side, height: side))!
    let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.interpolationQuality = .high
    context.draw(crop, in: CGRect(x: 0, y: 0, width: size, height: size))
    let data = NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .jpeg, properties: [.compressionFactor: 0.75])!
    try data.write(to: output.appendingPathComponent(file.lastPathComponent))
  }
}
