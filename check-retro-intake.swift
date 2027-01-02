// SPDX-License-Identifier: MIT
import AppKit
import WebKit

func fail(_ reason: String) -> Never {
    fputs("\(reason)\n", stderr)
    exit(1)
}

final class Check: NSObject, WKNavigationDelegate {
    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(error.localizedDescription)
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        view.callAsyncJavaScript(#"""
        const get = id => document.getElementById(id)
        const until = async (check, name) => {
            for (let i = 0; i < 100; i++) {
                if (check()) return
                await new Promise(resolve => setTimeout(resolve, 50))
            }
            throw Error(name)
        }
        // Keep animation ticks deterministic in a non-activating WebKit view.
        window.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 16)
        window.cancelAnimationFrame = clearTimeout
        await until(() => !get('reset').disabled, 'demo did not boot: ' + get('status').textContent)
        if (get('pause').textContent === 'Resume') get('pause').click()
        const colored = () => {
            const canvas = get('screen')
            const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
            const first = pixels[0] | pixels[1] << 8 | pixels[2] << 16
            for (let i = 4; i < pixels.length; i += 4) {
                if ((pixels[i] | pixels[i + 1] << 8 | pixels[i + 2] << 16) !== first) return true
            }
            return false
        }
        await until(colored, 'guest rendered no picture')
        if (get('engine')) {
            if (get('engine').value === 'jsnes') {
                if (!get('debug-toggle').hidden || !get('save').hidden) throw Error('unsupported JSNES controls visible')
                get('reset').click()
                await until(colored, 'JSNES reset did not restart cartridge')
                return 'JSNES JavaScript demo boot, pixel output and reset'
            }
            get('save').click()
            if (!/^Saved/.test(get('status').textContent)) throw Error(get('status').textContent)
            get('load').click()
            if (!/^Loaded/.test(get('status').textContent)) throw Error(get('status').textContent)
            return 'CrispNES demo boot, save and restore'
        }
        get('save').click()
        if (!/^Saved/.test(get('status').textContent)) throw Error('C64 save: ' + get('status').textContent)
        get('load').click()
        if (!/^Loaded/.test(get('status').textContent)) throw Error('C64 restore: ' + get('status').textContent)
        get('basic').click()
        await until(() => get('status').textContent === 'C64 BASIC', 'C64 BASIC did not boot')
        if (get('joystick').getAttribute('aria-pressed') !== 'false') throw Error('BASIC did not select keyboard input')
        if (get('pause').textContent === 'Resume') get('pause').click()
        const canvas = get('screen')
        for (const [key, code] of [['P','KeyP'],['R','KeyR'],['I','KeyI'],['N','KeyN'],['T','KeyT'],
            [' ','Space'],['4','Digit4'],['2','Digit2'],['Enter','Enter']]) {
            canvas.dispatchEvent(new KeyboardEvent('keydown', {key, code}))
            await new Promise(resolve => setTimeout(resolve, 70))
            canvas.dispatchEvent(new KeyboardEvent('keyup', {key, code}))
            await new Promise(resolve => setTimeout(resolve, 100))
        }
        get('save').click()
        const key = Object.keys(localStorage).find(key => key.startsWith('crispc64.state.') && key.endsWith('.0'))
        const snapshot = atob(localStorage.getItem(key))
        if (!snapshot.includes(' 42 ')) throw Error('C64 guest did not print 42')
        return 'CrispC64 rendered the demo, saved and restored it, and executed PRINT 42 in open BASIC'
        """#, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value): print("PASS:", value); exit(0)
            case .failure(let error): fail(String(describing: error))
            }
        }
    }
}

guard CommandLine.arguments.count == 2, let url = URL(string: CommandLine.arguments[1]),
      url.host == "127.0.0.1", url.scheme == "http" else {
    fail("Pass a loopback URL to the CrispNES player.")
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
if #available(macOS 14, *) { config.preferences.inactiveSchedulingPolicy = .none }
let check = Check()
let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 800, height: 600), configuration: config)
view.navigationDelegate = check
view.load(URLRequest(url: url))
DispatchQueue.main.asyncAfter(deadline: .now() + 35) { fail("WebKit check timed out") }
app.run()
