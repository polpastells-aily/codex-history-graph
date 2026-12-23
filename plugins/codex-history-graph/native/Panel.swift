import AppKit
import ApplicationServices
import WebKit
import Carbon.HIToolbox

private let defaults = UserDefaults.standard
private let codexID = "com.openai.codex"
private let toggleHotKeyID = EventHotKeyID(signature:0x48475250,id:1)

private func isToggleHotKey(_ event: EventRef?) -> Bool {
    guard let event else { return false }
    var id = EventHotKeyID()
    let status = GetEventParameter(event, EventParamName(kEventParamDirectObject),
                                   EventParamType(typeEventHotKeyID), nil,
                                   MemoryLayout<EventHotKeyID>.size, nil, &id)
    return status == noErr && id.signature == toggleHotKeyID.signature && id.id == toggleHotKeyID.id
}
private let home = Bundle.main.bundleURL.deletingLastPathComponent()
private func dictionary(_ name: String) -> [String: Any]? {
    guard let data = try? Data(contentsOf: home.appendingPathComponent(name)),
          let value = try? JSONSerialization.jsonObject(with: data) else { return nil }
    return value as? [String: Any]
}
final class Panel: NSPanel {
    override var canBecomeKey: Bool { true }
}
final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var panel: Panel!
    var view: WKWebView!
    var status: NSStatusItem!
    var hotkey: EventHotKeyRef?
    var request = ""
    var port: Int?
    var wanted = true
    var selectionTimer: Timer?
    var accessibilityObserver: AXObserver?
    var observedProcess: pid_t?
    var observedWindow: AXUIElement?
    var lastSelection: [String] = []
    var snapTask: DispatchWorkItem?
    var onlyCodex: Bool { defaults.bool(forKey: "focus") }
    var pinned: Bool { defaults.bool(forKey: "pinned") }
    var panelLevel: NSWindow.Level { pinned || onlyCodex ? .floating : .normal }

    func applicationDidFinishLaunching(_ notification: Notification) {
        defaults.register(defaults: ["pinned":true,"snap":true])
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        status.button?.image = NSImage(systemSymbolName:"point.3.connected.trianglepath.dotted",accessibilityDescription:"History Graph") ?? NSImage(systemSymbolName:"arrow.triangle.branch",accessibilityDescription:"History Graph")
        status.button?.target = self
        status.button?.action = #selector(statusAction)
        status.button?.sendAction(on: [.leftMouseUp,.rightMouseUp])
        let rect = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1200,height:800)
        let width = min(560, rect.width - 40)
        panel = Panel(contentRect:NSRect(x:rect.maxX-width-20,y:rect.midY-300,width:width,height:min(600,rect.height-48)),styleMask:[.titled,.closable,.resizable,.utilityWindow,.nonactivatingPanel],backing:.buffered,defer:false)
        panel.title = "History Graph"
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        panel.isFloatingPanel = true
        panel.collectionBehavior = [.moveToActiveSpace,.fullScreenAuxiliary]
        panel.minSize = NSSize(width:234,height:260)
        panel.setFrameAutosaveName("HistoryGraph04")
        panel.delegate = self
        let config = WKWebViewConfiguration()
        config.userContentController.add(self,name:"historyPanel")
        view = WKWebView(frame:.zero,configuration:config)
        view.navigationDelegate = self
        panel.contentView = view
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(focusChanged),name:NSWorkspace.didActivateApplicationNotification,object:nil)
        installShortcut()
        selectionTimer = Timer.scheduledTimer(withTimeInterval: 0.75, repeats: true) { [weak self] _ in
            self?.followConversation()
        }
        show()
    }
    @objc func enableFollowing() {
        let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
        lastSelection = []
        followConversation()
    }

    func observeCodex(_ app: NSRunningApplication) {
        if observedProcess == app.processIdentifier {return}
        if let observer = accessibilityObserver {
            CFRunLoopRemoveSource(CFRunLoopGetMain(),AXObserverGetRunLoopSource(observer),.defaultMode)
        }
        accessibilityObserver = nil
        observedProcess = nil
        observedWindow = nil
        var observer: AXObserver?
        let status = AXObserverCreate(app.processIdentifier, { _,_,_,context in
            guard let context else {return}
            Unmanaged<Controller>.fromOpaque(context).takeUnretainedValue().followConversation()
        }, &observer)
        guard status == .success, let observer else {return}
        let application = AXUIElementCreateApplication(app.processIdentifier)
        let context = Unmanaged.passUnretained(self).toOpaque()
        AXObserverAddNotification(observer,application,kAXFocusedWindowChangedNotification as CFString,context)
        AXObserverAddNotification(observer,application,kAXFocusedUIElementChangedNotification as CFString,context)
        CFRunLoopAddSource(CFRunLoopGetMain(),AXObserverGetRunLoopSource(observer),.defaultMode)
        accessibilityObserver = observer
        observedProcess = app.processIdentifier
    }

    func observeWindow(_ window: AXUIElement) {
        guard let observer = accessibilityObserver else {return}
        if let old = observedWindow {
            if CFEqual(old,window) {return}
            AXObserverRemoveNotification(observer,old,kAXTitleChangedNotification as CFString)
        }
        let context = Unmanaged.passUnretained(self).toOpaque()
        AXObserverAddNotification(observer,window,kAXTitleChangedNotification as CFString,context)
        observedWindow = window
    }

    func followConversation() {
        guard panel.isVisible, AXIsProcessTrusted(),
              let front = NSWorkspace.shared.frontmostApplication else {return}
        let app: NSRunningApplication
        if front.bundleIdentifier == codexID {
            app = front
        } else if front.bundleIdentifier == Bundle.main.bundleIdentifier,
                  let codex = NSRunningApplication.runningApplications(withBundleIdentifier:codexID).first {
            app = codex
        } else {
            return
        }
        observeCodex(app)
        let application = AXUIElementCreateApplication(app.processIdentifier)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(application, kAXFocusedWindowAttribute as CFString, &value) == .success,
              let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return }
        let window = value as! AXUIElement
        observeWindow(window)
        func stringAttribute(_ attribute: String) -> String {
            var result: CFTypeRef?
            AXUIElementCopyAttributeValue(window, attribute as CFString, &result)
            return result as? String ?? (result as? URL)?.absoluteString ?? ""
        }
        let document = stringAttribute(kAXDocumentAttribute)
        let id = document.range(of: #"(?<=/threads/)[0-9a-fA-F-]{36}(?=$|[/?#])"#, options: .regularExpression)
            .map { String(document[$0]).lowercased() } ?? ""
        let title = stringAttribute(kAXTitleAttribute)
        let selection = [id, title]
        guard selection != lastSelection, !id.isEmpty || !title.isEmpty else { return }
        guard let data = try? JSONEncoder().encode(selection),
              let json = String(data: data, encoding: .utf8) else { return }
        view.evaluateJavaScript("window.followCodexConversation?.(...\(json))") { [weak self] result, _ in
            if result as? Bool == true { self?.lastSelection = selection }
        }
    }

    func installShortcut() {
        var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _,event,_ in
            guard isToggleHotKey(event) else {return OSStatus(eventNotHandledErr)}
            DispatchQueue.main.async { (NSApp.delegate as? Controller)?.toggle() }
            return noErr
        },1,&type,nil,nil)
        let result = RegisterEventHotKey(UInt32(kVK_ANSI_G),UInt32(cmdKey | optionKey),toggleHotKeyID,GetApplicationEventTarget(),0,&hotkey)
        status.button?.toolTip = result == noErr ? "History Graph  ⌥⌘G · Right-click for settings" : "History Graph · Shortcut unavailable. Right-click for settings."
    }
    func loadRequest() {
        guard let server = dictionary("server.json"),let raw = server["url"] as? String,
              var url = URLComponents(string:raw),url.scheme=="http",url.host=="127.0.0.1",url.port != nil else {return}
        let data = dictionary("panel.json") ?? [:]
        let stamp = (data["stamp"] as? String ?? "") + raw
        if request == stamp { return }
        lastSelection = []
        request = stamp
        port = url.port
        url.queryItems = ["thread","node","scope"].compactMap { key in
            guard let text = data[key] as? String else {return nil}
            return URLQueryItem(name:key,value:text)
        }
        if let target = url.url { view.load(URLRequest(url:target)) }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        let url = action.request.url
        decisionHandler(url?.scheme=="http" && url?.host=="127.0.0.1" && url?.port==port && action.targetFrame?.isMainFrame==true ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { request = ""; loadRequest() }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {show();return true}
    func windowShouldClose(_ sender:NSWindow)->Bool {hide();return false}
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {false}
    func show(){
        wanted = true
        loadRequest()
        panel.level = panelLevel
        panel.orderFrontRegardless()
        update()
    }
    @objc func hide(){wanted=false;panel.orderOut(nil)}
    @objc func toggle(){if panel.isVisible {hide()}else{show()}}
    @objc func focusChanged(){
        guard onlyCodex && wanted else {return}
        let front = NSWorkspace.shared.frontmostApplication?.bundleIdentifier
        if front==codexID || front==Bundle.main.bundleIdentifier {panel.orderFront(nil)}else{panel.orderOut(nil)}
    }
    @objc func statusAction(){
        if NSApp.currentEvent?.type != .rightMouseUp {toggle();return}
        let menu = NSMenu()
        let items = [("Toggle History Graph",#selector(toggle),false),("Always on top",#selector(pin),pinned),("Show only when Codex is active",#selector(focus),onlyCodex),("Snap to nearby windows",#selector(snap),defaults.bool(forKey:"snap")),("Zoom window",#selector(zoomWindow),false),("Follow Codex conversations",#selector(enableFollowing),AXIsProcessTrusted()),("Quit floating window",#selector(quit),false)]
        for (title,action,on) in items {
            let item=menu.addItem(withTitle:title,action:action,keyEquivalent:"")
            item.target=self;item.state=on ? .on : .off
        }
        status.menu=menu;status.button?.performClick(nil);status.menu=nil
    }
    @objc func pin(){defaults.set(!pinned,forKey:"pinned");panel.level=panelLevel;update()}
    @objc func focus(){defaults.set(!onlyCodex,forKey:"focus");panel.level=panelLevel;focusChanged();update()}
    @objc func snap(){defaults.set(!defaults.bool(forKey:"snap"),forKey:"snap");update()}
    @objc func zoomWindow(){panel.zoom(nil)}
    @objc func quit(){NSApp.terminate(nil)}
    func windowDidMove(_ notification: Notification) {
        snapTask?.cancel()
        if !defaults.bool(forKey:"snap") {return}
        let task=DispatchWorkItem { [weak self] in self?.align() }
        snapTask=task; DispatchQueue.main.asyncAfter(deadline:.now()+0.21,execute:task)
    }
    func align(){
        guard panel.isVisible, let screen=panel.screen?.visibleFrame else{return}
        let frame=panel.frame
        var targets=[screen.minX+6,screen.maxX-frame.width-6]
        if let pid=NSRunningApplication.runningApplications(withBundleIdentifier:codexID).first?.processIdentifier,
           let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] {
            for win in windows where win[kCGWindowOwnerPID as String] as? Int32 == pid && win[kCGWindowLayer as String] as? Int == 0 {
                guard let bounds=win[kCGWindowBounds as String] as? [String:CGFloat],let x=bounds["X"],let width=bounds["Width"],width>400 else{continue}
                targets += [x-frame.width-6,x+width+6]
            }
        }
        if let x=targets.filter({$0>=screen.minX && $0+frame.width<=screen.maxX}).min(by:{abs($0-frame.minX)<abs($1-frame.minX)}),
           abs(x-frame.minX)<16 && abs(x-frame.minX)>0.9 {panel.setFrameOrigin(NSPoint(x:x,y:frame.minY))}
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host=="127.0.0.1",message.frameInfo.securityOrigin.port==port else{return}
        switch message.body as? String {
        case "pin":pin()
        case "focus":focus()
        case "snap":snap()
        case "zoomWindow":zoomWindow()
        case "hide":hide()
        case "quit":quit()
        case "ready":update()
        case "follow":enableFollowing()
        default:break
        }
    }
    func update(){
        let state=["pin":pinned,"focus":onlyCodex,"snap":defaults.bool(forKey:"snap"),"shortcut":hotkey != nil]
        if let data=try? JSONSerialization.data(withJSONObject:state),let json=String(data:data,encoding:.utf8){
            view.evaluateJavaScript("window.panelOptions="+json)
        }
    }
}
let app=NSApplication.shared
let main=Controller()
app.delegate=main
app.setActivationPolicy(.accessory)
app.run()
