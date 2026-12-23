// Run from repository root with: swift scripts/render-demo.swift
// All artwork and motion are drawn from fictional project data. No desktop,
// browser, local conversation history, or network access is used.
import AppKit
import ImageIO
import UniformTypeIdentifiers

let output = URL(fileURLWithPath: "docs/images", isDirectory: true)
let ink = 0x4C4F69, body = 0x5C5F77, soft = 0x6C6F85
let hair = 0xCCD0DA, wire = 0x9CA0B0, blue = 0x8839EF, paper = 0xEFF1F5
func color(_ rgb:Int,_ alpha:CGFloat=1) -> NSColor {
    NSColor(srgbRed: CGFloat(rgb>>16)/255, green: CGFloat((rgb>>8)&255)/255,
            blue: CGFloat(rgb&255)/255, alpha:alpha)
}
typealias R = CGRect
typealias P = CGPoint
var ctx:CGContext!
func draw(_ w:Int,_ h:Int,_ scale:Int=1,_ content:()->Void)->CGImage {
    let gc=CGContext(data:nil,width:w*scale,height:h*scale,bitsPerComponent:8,bytesPerRow:0,
        space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx=gc
    gc.translateBy(x:0,y:CGFloat(h*scale))
    gc.scaleBy(x:CGFloat(scale),y:-CGFloat(scale))
    gc.setLineCap(.round);gc.setLineJoin(.round)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current=NSGraphicsContext(cgContext:gc,flipped:true)
    content()
    NSGraphicsContext.restoreGraphicsState()
    return gc.makeImage()!
}
func group(_ x:CGFloat=0,_ y:CGFloat=0,_ scale:CGFloat=1,_ alpha:CGFloat=1,_ content:()->Void) {
    ctx.saveGState();ctx.translateBy(x:x,y:y);ctx.scaleBy(x:scale,y:scale)
    if alpha<1 {ctx.setAlpha(max(0,alpha));ctx.beginTransparencyLayer(auxiliaryInfo:nil)}
    content()
    if alpha<1 {ctx.endTransparencyLayer()}
    ctx.restoreGState()
}
func rect(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ r:CGFloat,_ fill:Int,_ edge:Int?=nil){
    let path=CGPath(roundedRect:R(x:x,y:y,width:w,height:h),cornerWidth:r,cornerHeight:r,transform:nil)
    ctx.addPath(path);ctx.setFillColor(color(fill).cgColor);ctx.fillPath()
    if let edge=edge{ctx.addPath(path);ctx.setStrokeColor(color(edge).cgColor);ctx.setLineWidth(1);ctx.strokePath()}
}
func shadow(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ r:CGFloat,_ strength:CGFloat=0.15){
    ctx.saveGState()
    ctx.setShadow(offset:CGSize(width:0,height:-8),blur:26,color:color(0x263748,strength).cgColor)
    rect(x,y,w,h,r,paper);ctx.restoreGState()
}
func circle(_ x:CGFloat,_ y:CGFloat,_ radius:CGFloat,_ fill:Int,_ edge:Int?=nil,_ sw:CGFloat=1.4){
    let box=R(x:x-radius,y:y-radius,width:2*radius,height:2*radius)
    ctx.setFillColor(color(fill).cgColor);ctx.fillEllipse(in:box)
    if let edge=edge{ctx.setStrokeColor(color(edge).cgColor);ctx.setLineWidth(sw);ctx.strokeEllipse(in:box)}
}
func line(_ x:CGFloat,_ y:CGFloat,_ u:CGFloat,_ v:CGFloat,_ c:Int=hair,_ width:CGFloat=1){
    ctx.move(to:P(x:x,y:y));ctx.addLine(to:P(x:u,y:v))
    ctx.setStrokeColor(color(c).cgColor);ctx.setLineWidth(width);ctx.strokePath()
}
func text(_ t:String,_ x:CGFloat,_ y:CGFloat,_ size:CGFloat=14,_ c:Int=ink,
          _ weight:NSFont.Weight = .regular,_ mono:Bool=false){
    let font=mono ? NSFont.monospacedSystemFont(ofSize:size,weight:weight) : NSFont.systemFont(ofSize:size,weight:weight)
    let str = NSAttributedString(string:t,attributes:[.font:font,.foregroundColor:color(c)])
    str.draw(at:P(x:x,y:y-str.size().height/2))
}
func lights(_ x:CGFloat,_ y:CGFloat){
    for (i,c) in [0xFB655C,0xFCBD44,0x35C659].enumerated(){circle(x+CGFloat(i)*19,y,5.8,c)}
}
func backdrop(_ w:CGFloat,_ h:CGFloat){
    let g=CGGradient(colorsSpace:CGColorSpace(name:CGColorSpace.sRGB),colors:[color(0xE9EDF0).cgColor,color(0xD9E3EB).cgColor,color(0xD7DEEA).cgColor] as CFArray,locations:[0,0.57,1])!
    ctx.drawLinearGradient(g,start:.zero,end:P(x:w,y:h),options:[])
}
func icon(_ what:String,_ x:CGFloat,_ y:CGFloat,_ c:Int=soft){
    group(x,y){
        let path=CGMutablePath()
        func move(_ x:CGFloat,_ y:CGFloat){path.move(to:P(x:x,y:y))}
        func to(_ x:CGFloat,_ y:CGFloat){path.addLine(to:P(x:x,y:y))}
        switch what {
        case "folder":
            move(-8,-4);to(-8,5);to(-7,6);to(7,6);to(8,5);to(8,-3);to(7,-4);to(0,-4);to(-2,-6);to(-7,-6);to(-8,-5);path.closeSubpath()
        case "search":
            path.addEllipse(in:R(x:-7,y:-7,width:11,height:11));move(3,3);to(8,8)
        case "split":
            path.addRoundedRect(in:R(x:-8,y:-6,width:16,height:12),cornerWidth:2,cornerHeight:2)
            move(2,-6);to(2,6)
        case "compose":
            move(1,-6);to(-6,-6);to(-6,6);to(6,6);to(6,-1);move(-1,1);to(7,-7);to(8,-6);to(0,2);to(-2,2);path.closeSubpath()
        case "plus":move(-6,0);to(6,0);move(0,-6);to(0,6)
        case "copy":
            path.addRoundedRect(in:R(x:-6,y:-3,width:9,height:10),cornerWidth:1.8,cornerHeight:1.8)
            move(-3,-6);to(5,-6);to(6,-5);to(6,3)
        case "up":
            move(0,6);to(0,-6);move(-5,-1);to(0,-6);to(5,-1)
        case "down":move(-3,-1);to(0,2);to(3,-1)
        case "cross":move(-4,-4);to(4,4);move(-4,4);to(4,-4)
        case "more":for i in -1...1{circle(CGFloat(i)*5,0,1.2,c)}
        case "plugin":
            for i in [CGFloat(-6),1]{for j in [CGFloat(-6),1]{path.addRoundedRect(in:R(x:i,y:j,width:5,height:5),cornerWidth:1,cornerHeight:1)}}
        default:break
        }
        ctx.addPath(path);ctx.setLineWidth(1.35);ctx.setStrokeColor(color(c).cgColor);ctx.strokePath()
    }
}
func dot(_ x:CGFloat,_ y:CGFloat,_ active:Bool){
    if active{circle(x,y,10,0xE6EFF8);circle(x,y,5.1,blue)}
    else{circle(x,y,4.5,paper,0xA8B0BB)}
}
func elbow(_ x:CGFloat,_ y:CGFloat,_ u:CGFloat,_ v:CGFloat){
    let mid=(y+v)/2
    ctx.move(to:P(x:x,y:y+4));ctx.addArc(tangent1End:P(x:x,y:mid),tangent2End:P(x:u,y:mid),radius:13)
    ctx.addArc(tangent1End:P(x:u,y:mid),tangent2End:P(x:u,y:v),radius:13)
    ctx.addLine(to:P(x:u,y:v-4));ctx.setLineWidth(1.35);ctx.setStrokeColor(color(wire).cgColor);ctx.strokePath()
}
// Wide layout uses a second lane for the alternative explored at turn two.
func map(_ shift:CGFloat=0,_ branch:CGFloat=1,_ chosen:Int=7){
    let names = ["Offline note search","Index titles","Prefix matching","Highlight matches","Check empty state","Fuzzy matching","Limit edit distance","Test typos"]
    let step:CGFloat=66
    group(0,shift){
        line(0,0,0,step*4,0xB4BEC9,1.4)
        if branch>0{group(0,0,1,branch){
            elbow(0,step,166,step*2);line(166,step*2,166,step*4,0xACB5C0,1.4)
        }}
        for (i,title) in names.enumerated(){
            if i>=5 && branch==0{continue}
            let x:CGFloat=i>=5 ? 166:0, y=CGFloat(i>=5 ? i-3:i)*step
            group(x,y,1,i>=5 ? branch:1){
                dot(0,0,i==chosen)
                text(title,18,0,14,i==chosen ? ink:body,i==chosen ? .semibold:.regular)
            }
        }
    }
}
func narrow(){
    line(0,0,0,378,wire,1.4);elbow(0,54,26,108);line(26,108,26,216,0xAAB6C2,1.4)
    for (i,label) in ["Offline note search","Index titles","Fuzzy matching","Limit edit distance","Test typos","Prefix matching","Highlight matches","Check empty state"].enumerated(){
        let x:CGFloat = (2...4).contains(i) ? 26:0
        let y=CGFloat(i)*54
        dot(x,y,i==4);text(label,x+19,y,14,i==4 ? ink:body,i==4 ? .semibold:.regular)
    }
}
func sidebar(){
    rect(0,0,207,644,0,0xF7F8F9);line(207,0,207,644)
    lights(24,25);icon("split",182,25)
    for (i,item) in [("compose","New chat"),("search","Search"),("plugin","Plugins")].enumerated(){
        let y=CGFloat(i)*34+76;icon(item.0,28,y,body);text(item.1,49,y,13,ink)
    }
    text("Projects",20,199,12,soft,.medium)
    for (i,s) in ["Fieldnotes","Offline note search","Organize shortcuts","Improve Markdown preview","Studio","Update color tokens","Export SVG icons"].enumerated(){
        let y=CGFloat(i)*35+234+(i>3 ? 13:0)
        let folder=i==0 || i==4
        if folder{icon("folder",28,y)}
        if i==1{rect(12,y-15,183,31,8,0xE8EBEF);circle(27,y,3.3,blue)}
        text(s,folder ? 47:45,y,13,folder ? ink:body,folder || i==1 ? .medium:.regular)
    }
    icon("more",27,617);text("Settings",47,617,13,body)
}
func composer(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ message:String=""){
    rect(x,y,w,96,17,paper,0xDFE2E5)
    text(message.isEmpty ? "Ask a follow-up…":message,x+17,y+25,14,message.isEmpty ? 0x969BA2:ink)
    icon("plus",x+23,y+71);text("Codex",x+47,y+71,13,body,.medium)
    icon("down",x+99,y+71)
    circle(x+w-26,y+70,14,message.isEmpty ? 0xE9EBEE:ink);icon("up",x+w-26,y+70,message.isEmpty ? soft:paper)
}
func chat(_ w:CGFloat){
    text("Offline note search",24,25,14,ink,.semibold);text("Fieldnotes",159,25,13,soft)
    icon("more",w-57,25);icon("split",w-25,25);line(0,51,w,51)
    let l:CGFloat=38
    rect(w-344,89,306,43,15,0xF2F3F5)
    text("Can search handle a typo?",w-326,110,15)
    text("Try prefixes, then fuzzy-match longer words.",l,177,15)
    text("Require exact matches for short words.",l,205,15)
    rect(l,239,w-76,116,12,0xF6F7F9)
    text("search.ts",l+17,261,12,soft,.medium,true);icon("copy",w-61,261)
    text("const",l+17,295,14,0x885696,.medium,true)
    text(" maxEdits = query.length >= 5 ? 1 : 0",l+59,295,14,0x335675,.regular,true)
    text("return",l+17,322,14,0x885696,.medium,true)
    text(" findTitles(query, maxEdits)",l+67,322,14,0x335675,.regular,true)
    text("Checked search against two notes",l,394,15,ink,.semibold)
    text("•   desgn finds Design notes.",l,427,14,body)
    text("•   UI returns exact matches.",l,454,14,body)
    icon("copy",l+7,489);text("2 tests passed",l+27,489,12,soft)
    composer(28,529,w-56)
}
func still(_ floating:Bool)->CGImage{
    draw(1280,740,2){
        backdrop(1280,740)
        let w:CGFloat=floating ? 866:1192
        let center:CGFloat=floating ? 659:565
        shadow(44,44,w,644,18,0.19)
        group(44,44){
            ctx.addPath(CGPath(roundedRect:R(x:0,y:0,width:w,height:644),cornerWidth:18,cornerHeight:18,transform:nil));ctx.clip()
            sidebar()
            group(207,0){chat(center)}
            if !floating {
                group(207+center,0){
                    line(0,0,0,644);line(0,51,420,51)
                    icon("split",26,25);text("History Graph",47,25,13,ink,.medium)
                    icon("more",366,25);icon("cross",394,25)
                    group(56,207,1.07){map()}
                }
            }
        }
        if floating{
            shadow(924,104,312,532,16,0.22)
            group(924,104){
                circle(19,17,5,0xFE655D);circle(36,17,5,0xD6D8DA)
                group(43,86){narrow()}
            }
        }
    }
}
func save(_ name:String,_ image:CGImage){
    let d=CGImageDestinationCreateWithURL(output.appendingPathComponent(name) as CFURL,UTType.png.identifier as CFString,1,nil)!
    CGImageDestinationAddImage(d,image,nil);precondition(CGImageDestinationFinalize(d))
}
save("main.png",still(false))
save("floating.png",still(true))

// Interaction storyboard. A new node is added only after the simulated native send.
func progress(_ time:CGFloat,_ start:CGFloat,_ end:CGFloat)->CGFloat {
    let d=min(1,max(0,(time-start)/(end-start)))
    return d*d*(3-2*d)
}
func overview(){
    for (i,name) in ["Fieldnotes","Studio"].enumerated(){
        let y=CGFloat(i)*182
        circle(0,y,5,0xA5B1BF);text(name,18,y,16,ink,.semibold)
        let labels=i==0 ? ["Offline note search","Organize shortcuts","Improve Markdown preview"]:["Update color tokens","Export SVG icons"]
        for (j,t) in labels.enumerated(){
            let v=y+CGFloat(j+1)*41
            ctx.move(to:P(x:0,y:y+6));ctx.addArc(tangent1End:P(x:0,y:v),tangent2End:P(x:26,y:v),radius:12)
            ctx.addLine(to:P(x:24,y:v));ctx.setStrokeColor(color(wire).cgColor);ctx.setLineWidth(1)
            ctx.strokePath();dot(26,v,i==0 && j==0)
            text(t,45,v,15,body)
        }
    }
}
func pointer(_ x:CGFloat,_ y:CGFloat,_ pulse:CGFloat){
    if pulse>0 && pulse<1{
        group(0,0,1,1-pulse){circle(x,y,6+20*pulse,0xC2D9F3,blue)}
    }
    group(x,y){
        let cursor=CGMutablePath();cursor.move(to:.zero)
        for p in [(1,20),(6,15),(10,23),(14,21),(10,13),(17,12)]{
            cursor.addLine(to:P(x:p.0,y:p.1))
        }
        cursor.closeSubpath()
        ctx.setShadow(offset:CGSize(width:0,height:-1),blur:2,color:color(0x000000,0.3).cgColor)
        ctx.addPath(cursor);ctx.setFillColor(color(0x21242B).cgColor)
        ctx.setStrokeColor(color(paper).cgColor);ctx.setLineWidth(1.5);ctx.drawPath(using:.fillStroke)
    }
}
func stillFrame(_ t:CGFloat)->CGImage{
    draw(940,520){
        rect(0,0,940,520,0,0xE2E9F1)
        shadow(20,18,900,480,15,0.12)
        group(20,18){
            let branched=t>=5.6, sent=t>=8.2
            lights(23,24);text(branched ? "Branch · Index titles":"Offline note search",96,24,15,ink,.semibold)
            icon("more",452,24)
            icon("split",508,24);text(t>=1.1 && t<2.9 ? "All conversations":"History Graph",528,24,14,ink,.medium)
            icon("cross",874,24)
            line(0,47,900,47);line(480,0,480,480)
            rect(202,78,248,42,15,0xF2F3F5)
            text("Index the local note titles.",222,99,15)
            text("Search now reads from the title index.",31,161,16)
            text("The index updates as notes change.",31,190,16,body)
            if !branched || sent {
                rect(193,226,257,42,15,0xF2F3F5)
                text(!sent ? "Add prefix matching and an empty state.":"Allow one typo with fuzzy matching.",211,247,15)
                group(0,0,1,!sent ? 1:progress(t,8.36,8.76)){
                    text(!sent ? "Matching prefixes are highlighted.":"Fuzzy search covers words of 5+ letters.",31,307,16)
                    text(!sent ? "If no titles match, try another keyword.":"It allows one typo. Short words match exactly.",31,336,16)
                }
            }
            let sample="Allow one typo with fuzzy matching."
            let count=Int(max(0,min(1,(t-6.3)/1.22))*CGFloat(sample.count))
            composer(26,365,428,sent ? "":String(sample.prefix(count)))
            group(480,47){
                ctx.clip(to:R(x:0,y:0,width:420,height:433))
                let out=progress(t,0.55,1.22)-progress(t,2.69,3.16)
                let blend=progress(t,0.95,1.27)-progress(t,2.74,3.03)
                let reveal=progress(t,8.35,8.72)
                if blend<1 {
                    let factor=1.1-out*0.5
                    group(210-(70+66*reveal)*factor,217-132*factor,factor,1-blend){
                        map(0,0,branched ? (sent ? -1:1):4)
                        if reveal>0 {
                            group(0,0,1,reveal){
                                elbow(0,66,166,132);dot(166,132,true)
                                text("Fuzzy matching",184,132,14,ink,.semibold)
                            }
                        }
                    }
                }
                if blend>0{
                    let zoom=1+progress(t,2.4,2.98)*0.22
                    group(93,81,zoom,blend){overview()}
                }
            }
            if t>=4.28 && t<5.6{
                group(651,209,1,progress(t,4.28,4.43)){
                    shadow(0,0,197,207,12,0.14);rect(0,0,197,207,12,paper,hair)
                    if t>=4.8{rect(6,6,185,32,7,0xEFF2F6)}
                    for (i,s) in ["Fork here","Copy search excerpt","View file changes","Favorite turn","Rename turn","Collapse descendants"].enumerated(){
                        text(s,17,22+CGFloat(i)*32+(i>2 ? 4:0),14,ink)
                    }
                    line(11,103,186,103);text("⌘F",156,54,12,soft)
                }
            }
            let poses:[(CGFloat,CGFloat,CGFloat)]=[(0,804,266),(1.15,755,252),(2.02,685,170),(2.9,685,170),
              (3.94,640,190),(4.45,640,190),(5.03,786,232),(5.61,786,232),
              (6.31,189,390),(7.43,189,390),(8.04,427,432),(8.39,427,432),(9.22,826,288),(10.4,826,288)]
            var x:CGFloat=0,y:CGFloat=0
            for (a,b) in zip(poses,poses.dropFirst()) where t>=a.0 && t<=b.0 {
                let d=progress(t,a.0,b.0);x=a.1+(b.1-a.1)*d;y=a.2+(b.2-a.2)*d
            }
            var pulse:CGFloat=0
            for moment:CGFloat in [2.35,4.15,5.33,8.09] where t>=moment && t<moment+0.38{pulse=(t-moment)/0.38}
            pointer(x,y,pulse)
        }
    }
}
let gif=CGImageDestinationCreateWithURL(output.appendingPathComponent("walkthrough.gif") as CFURL,UTType.gif.identifier as CFString,105,nil)!
CGImageDestinationSetProperties(gif,[kCGImagePropertyGIFDictionary:[kCGImagePropertyGIFLoopCount:0]] as CFDictionary)
for i in 0...104{
    autoreleasepool{
        let frame=stillFrame(CGFloat(i)/10)
        if let d=ProcessInfo.processInfo.environment["GRAPH_PREVIEWS"],[15,48,70,96].contains(i) {
            let dest=CGImageDestinationCreateWithURL(URL(fileURLWithPath:d).appendingPathComponent("frame-\(i).png") as CFURL,UTType.png.identifier as CFString,1,nil)!
            CGImageDestinationAddImage(dest,frame,nil);_ = CGImageDestinationFinalize(dest)
        }
        CGImageDestinationAddImage(gif,frame,[kCGImagePropertyGIFDictionary:[kCGImagePropertyGIFDelayTime:0.1]] as CFDictionary)
    }
}
precondition(CGImageDestinationFinalize(gif))
