import AppKit

let output = URL(fileURLWithPath:CommandLine.arguments[1])
func draw(_ side: Int, _ name: String) throws {
    let size = NSSize(width: side, height: side)
    let image = NSImage(size: size)
    image.lockFocus()
    NSGraphicsContext.current!.cgContext.scaleBy(x: CGFloat(side)/1024, y: CGFloat(side)/1024)
    let tile = NSBezierPath(roundedRect: NSRect(x:70,y:70,width:884,height:884), xRadius:196,yRadius:196)
    NSGradient(starting: NSColor(srgbRed:0.08,green:0.25,blue:0.25,alpha:1),
               ending:NSColor(srgbRed:0.055,green:0.075,blue:0.12,alpha:1))!.draw(in:tile,angle:-80)
    for i in 0...2 {
        NSGraphicsContext.saveGraphicsState()
        let t = NSAffineTransform()
        t.translateX(by:CGFloat(380+i*132),yBy:512)
        t.rotate(byDegrees:CGFloat(13-i*13))
        t.concat()
        let card = NSBezierPath(roundedRect:NSRect(x:-188,y:-251,width:376,height:502),xRadius:68,yRadius:68)
        [NSColor(srgbRed:0.46,green:0.48,blue:0.96,alpha:1),
         NSColor(srgbRed:0.15,green:0.67,blue:0.79,alpha:1),
         NSColor(srgbRed:0.31,green:0.93,blue:0.74,alpha:1)][i].setFill()
        card.fill()
        if i==2 {
            let play = NSBezierPath()
            play.move(to:NSPoint(x:-68,y:-103))
            play.line(to:NSPoint(x:103,y:0))
            play.line(to:NSPoint(x:-68,y:103))
            play.close()
            NSColor(srgbRed:0.05,green:0.18,blue:0.20,alpha:1).setFill()
            play.fill()
        }
        NSGraphicsContext.restoreGraphicsState()
    }
    image.unlockFocus()
    let bitmap = NSBitmapImageRep(data:image.tiffRepresentation!)!
    try bitmap.representation(using:.png,properties:[:])!.write(to:output.appendingPathComponent(name))
}
for length in [16,32,128,256,512] {
    try draw(length,"icon_\(length)x\(length).png")
    try draw(length*2,"icon_\(length)x\(length)@2x.png")
}
