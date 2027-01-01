// SPDX-License-Identifier: MPL-2.0
import AppKit
import WebKit

func fail(_ reason: String) -> Never {
    fputs("\(reason)\n", stderr)
    exit(1)
}

final class Check: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        FileHandle.standardError.write(Data(("Checking " + String(describing: message.body) + "\n").utf8))
    }
    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        view.callAsyncJavaScript(#"""
        const until = async (check, name) => {
            for (let i = 0; i < 250; i++) {
                if (check()) return
                await new Promise(resolve => setTimeout(resolve, 40))
            }
            throw Error(name)
        }
        const countdown = document.createElement('iframe')
        countdown.src = document.querySelector('a[href="./countdown.html"]').href
        document.body.append(countdown)
        const bench = () => countdown.contentDocument
        const rows = () => [...bench().querySelectorAll('tbody tr')]
        await until(() => rows().length === 3, 'missing CPU results')
        const count = bench().querySelector('#count')
        count.value = '12'
        bench().querySelector('button').click()
        const cursor = bench().querySelector('#cursor')
        cursor.value = 12
        cursor.dispatchEvent(new Event('input'))
        if (!rows().every(row => row.cells[1].textContent === '37' && row.cells[3].textContent === '1'))
            throw Error('last write or steps differ')
        countdown.remove()
        const inspector = document.createElement('iframe')
        inspector.src = document.querySelector('#trace-link').href
        document.body.append(inspector)
        const field = id => inspector.contentDocument?.getElementById(id)
        await until(() => field('status')?.textContent.includes('ready'), 'trace startup')
        for (const cpu of ['W65C02', 'NMOS6502', 'Z80']) {
            field('cpu').value = cpu
            field('demo').click()
            field('break').value = '0202'
            field('run').click()
            if (!field('status').textContent.startsWith('breakpoint')) throw Error('break ' + cpu)
            field('step').click()
            if (!inspector.contentDocument.querySelector('tbody').textContent.includes('$4000 00 → 08'))
                throw Error('step ' + cpu)
            field('break').value = ''
            field('run').click()
            if (!field('status').textContent.startsWith('write')) throw Error('watch ' + cpu)
            const byte = () => field('dump').querySelector('.focus')?.textContent
            if (byte() !== '07') throw Error('live RAM ' + cpu)
            inspector.contentDocument.querySelector('tr[data-step="2"] button').click()
            if (byte() !== '08' || !field('dump').querySelector('.written.focus')) throw Error('memory step ' + cpu)
            const regs = () => field('registers').textContent
            if (!regs().includes('PC 0205') || !field('position').value.startsWith('Step 2 / 5'))
                throw Error('selected CPU ' + cpu)
            field('earlier').click()
            if (!regs().includes('PC 0202') || byte() !== '00' ||
                !field('registers').querySelector('.changed')) throw Error('earlier ' + cpu)
            field('later').click()
            if (!regs().includes('PC 0205') || byte() !== '08') throw Error('later ' + cpu)
            field('follow').value = 'stack'
            field('follow').dispatchEvent(new Event('change'))
            if (field('location').value !== (cpu === 'Z80' ? '0000' : '01FD')) throw Error('stack ' + cpu)
            field('follow').value = 'watch'
            field('follow').dispatchEvent(new Event('change'))
            field('timeline').value = '0'
            field('timeline').dispatchEvent(new Event('input'))
            if (!field('earlier').disabled || !regs().includes('PC 0200')) throw Error('initial CPU ' + cpu)
            if (byte() !== '00') throw Error('initial RAM ' + cpu)
            field('live').click()
            if (!field('later').disabled || !field('live').disabled) throw Error('latest controls ' + cpu)
            if (byte() !== '07') throw Error('latest RAM ' + cpu)
            field('follow').value = 'pc'
            field('follow').dispatchEvent(new Event('change'))
            if (field('location').value !== '0205') throw Error('PC memory ' + cpu)
            field('location').value = 'FFFF'
            field('location').dispatchEvent(new Event('input'))
            if (!field('next').disabled || byte() !== '00') throw Error('end RAM ' + cpu)
            field('prev').click()
            if (field('location').value !== 'FF80') throw Error('back page ' + cpu)
            field('follow').value = 'watch'
            field('follow').dispatchEvent(new Event('change'))
            field('reset').click()
            if (inspector.contentDocument.querySelector('tbody').rows.length) throw Error('reset ' + cpu)
            if (byte() !== '00') throw Error('reset memory ' + cpu)
        }
        inspector.remove()
        const links = [...document.querySelectorAll('#lab-link, a[href="./cpu-cores/demo/index.html"], a[href="./pc.html"], a[href="./retro.html?machine=c64"]')]
        if (!links.length) throw Error('no runners linked')
        for (const link of links) {
            const frame = document.createElement('iframe')
            frame.src = link.href
            document.body.append(frame)
            const get = id => frame.contentDocument?.getElementById(id)
            if (new URL(link.href).pathname.endsWith('/retro.html')) {
                await until(() => get('machine')?.value === 'c64', 'C64 route')
                get('media-toggle').click()
                if (get('media-panel').hidden || !get('setup').hidden) throw Error('C64 media drawer')
                frame.remove()
                continue
            }
            if (link.id === 'lab-link') {
                await until(() => get('cpu')?.options.length >= 53, 'processor list')
                // A background web view can throttle timers to seconds per poll.
                const action = name => new Promise(resolve => {
                    const observer = new MutationObserver(() => {
                        if (get('run').disabled) return
                        observer.disconnect()
                        resolve()
                    })
                    observer.observe(get('run'), {attributes:true, attributeFilter:['disabled']})
                    get(name).click()
                })
                for (const option of get('cpu').options) {
                    const id = option.value
                    window.webkit.messageHandlers.progress.postMessage(id)
                    get('cpu').value = id
                    get('cpu').dispatchEvent(new Event('change'))
                    const expected = id === 'cardiac' ? 'CARD  42' : ['microtronic','tms1600'].includes(id) ? '$0A' : '$2A'
                    await action('step')
                    if (!get('status').value.includes('1 step')) throw Error(id + ' step ' + get('error').textContent)
                    await action('run')
                    if (!get('events').textContent.includes(expected)) throw Error(id + ' output ' + get('error').textContent)
                    await action('reset')
                    if (!get('status').value.includes('0 steps') || get('events').textContent.includes(expected))
                        throw Error(id + ' reset ' + get('error').textContent)
                }
                for (const [id, bytes, input, output] of [
                    ['cardiac', '004\n504\n900', '-31', 'CARD  -31'],
                    ['microtronic', 'FF0 FE0 F00', 'B', 'OUT  $0B']
                ]) {
                    get('cpu').value = id
                    get('cpu').dispatchEvent(new Event('change'))
                    get('bytes').value = bytes
                    await action('run')
                    if (get('reply').hidden) throw Error(id + ' missing input')
                    get('answer').value = input
                    get('reply').requestSubmit()
                    await until(() => !get('run').disabled, id + ' reply')
                    if (!get('events').textContent.includes(output)) throw Error(id + ' reply output')
                }
                get('run').click()
                get('stop').click()
                if (get('status').value !== 'Stopped') throw Error('Stop worker')
                frame.remove()
                continue
            }
            await until(() => get('demo') && !get('demo').disabled, link.href)
            if (get('cpu')) {
                for (const cpu of ['w65c02', 'nmos6502', 'z80']) {
                    await until(() => !get('program-controls').disabled, 'booting ' + cpu)
                    get('cpu').value = cpu
                    get('demo').click()
                    await until(() => !get('execution-controls').disabled, 'loading ' + cpu)
                    get('step').click()
                    await until(() => !get('execution-controls').disabled, 'stepping ' + cpu)
                    get('run').click()
                    await until(() => get('memory').textContent.endsWith('= 0x2A'), 'running ' + cpu)
                    get('reset').click()
                    await until(() => get('memory').textContent.endsWith('= 0x00'), 'resetting ' + cpu)
                }
            } else {
                // Inactive WKWebViews do not reliably receive animation frames.
                const win = frame.contentWindow
                win.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 16)
                win.cancelAnimationFrame = clearTimeout
                get('demo').click()
                await until(() => get('serial').textContent.includes('386 demo ready'), '386 boot')
                get('serial-input').value = 'Hi'
                get('serial-send').click()
                await until(() => get('serial').textContent.includes('Hi'), '386 serial echo')
                get('pause').click()
                await until(() => !get('run').disabled, '386 pause')
            }
            frame.remove()
        }
        return links.map(link => link.textContent).join(', ')
        """#, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value): print("Passed countdown and linked players:", value); exit(0)
            case .failure(let error): fail(String(describing: error))
            }
        }
    }
}

guard CommandLine.arguments.count == 2, let url = URL(string: CommandLine.arguments[1]),
      url.host == "127.0.0.1", url.scheme == "http" else {
    fail("Usage: swift check-webkit.swift http://127.0.0.1:8000/")
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
if #available(macOS 14, *) { config.preferences.inactiveSchedulingPolicy = .none }
let check = Check()
config.userContentController.add(check, name: "progress")
let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 800, height: 600), configuration: config)
view.navigationDelegate = check
view.load(URLRequest(url: url))
DispatchQueue.main.asyncAfter(deadline: .now() + 150) { fail("WebKit check timed out") }
app.run()
