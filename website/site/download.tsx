import { useEffect, useState } from 'react'
import { ArrowDownToLine, Check, Copy, Share } from 'lucide-react'
import type { Here } from '../landing/get'
import { Flow } from '../../src/flow/flow'
const amount = (bytes: number) => (bytes / 1048576).toFixed(1) + ' MiB'
import { Frame } from './frame'
import { filesFor, lookAgain, osName, type Download, type Os } from './release'

const nameOf = (f: Download) => decodeURIComponent(f.url.split('/').at(-1)!)
// For whom each file is, how to get it going, and the same as a line for the terminal.
const kinds: Record<string, { who: string; steps: string; line?: (file: string) => string }> = {
  deb: { who: 'Ubuntu, Debian, Mint', steps: 'Open the file. The software center installs it and asks for your password.', line: (f) => `sudo apt install ./${f}` },
  rpm: { who: 'Fedora, openSUSE', steps: 'Open the file. The software center installs it and asks for your password.', line: (f) => `sudo dnf install ./${f}` },
  AppImage: { who: 'Any other Linux', steps: 'Allow the file to run in its properties, then open it. Nothing is installed.', line: (f) => `chmod +x ${f} && ./${f}` },
  exe: { who: 'Windows 10 and 11', steps: 'Verify the checksum before opening the installer. Windows may warn that the publisher is unknown.' },
  dmg: { who: 'macOS', steps: 'Verify the checksum, open the DMG and drag Hyperflow to Applications. macOS may block this build because it is not notarized.' },
}
const all: [Os, string][] = [['linux', 'logo-linux'], ['windows', 'logo-windows'], ['mac', 'logo-apple']]
function Line({ text }: { text: string }) {
  const [done, say] = useState(false)
  return (
    <p className="get-line">
      <code>{text}</code>
      <button
        type="button"
        aria-label={done ? 'Copied' : 'Copy the line'}
        onClick={() =>
          void navigator.clipboard?.writeText(text).then(() => {
            say(true)
            setTimeout(say, 1600, false)
          }).catch(() => window.prompt("Copy this command", text))
        }
      >
        {done ? <Check /> : <Copy />}
      </button>
    </p>
  )
}
// Somebody on a phone takes the address along to the computer.
function Along() {
  const [done, say] = useState(false)
  return (
    <button
      type="button"
      className="go"
      onClick={() => {
        const url = location.origin + '/download'
        if (navigator.share) return void navigator.share({ title: 'Hyperflow', url }).catch(() => {})
        void navigator.clipboard?.writeText(url).then(() => say(true)).catch(() => window.prompt("Copy this link", url))
      }}
    >
      {done ? <Check aria-hidden /> : <Share aria-hidden />}
      {done ? 'Link copied' : 'Send me the link'}
    </button>
  )
}
export function DownloadPage({ release, machine: first = {} }: Here) {
  const [machine, know] = useState(first),
    [chosen, choose] = useState<Os>(),
    [selected, take] = useState<string>(),
    [taken, took] = useState<Download>()
  useEffect(() => void lookAgain(first).then(know), [first])
  const os = chosen ?? machine.os ?? 'linux',
    here = os === machine.os,
    // The chip only counts for the computer somebody sits at.
    chip = here && machine.arm ? 'arm64' : 'x64',
    files = filesFor(release, os),
    fits = files.filter((f) => (f.arch ?? 'x64') === chip || os === 'mac'),
    list = fits.length ? fits : here && machine.arm ? [] : files,
    file = list.find((f) => f.url === selected) ?? list.find(f => here && (os === 'mac' ? f.arch === chip && machine.arm !== undefined : f.kind === machine.kind)) ?? list[0]
  const title = !release ? 'The desktop app is almost here' : machine.phone ? 'Hyperflow is for your computer' : 'Hyperflow on your computer'
  return (
    <Frame path="/download">
      <Flow className="get-top" tone="deep" seed={4.4} zoom={2.4}>
        <div className="wide">
          <div>
            <h1>{title}</h1>
            <p>
              The Hyperflow beta is free and open source. Your workspace stays on your computer. Get the installer from <a href="https://github.com/avriyyy/hyperflow/releases">GitHub Releases</a>.
            </p>
            {machine.phone && (
              <div className="get">
                <Along />
              </div>
            )}
          </div>
          <div className="get-card">
            <div role="radiogroup" aria-label="Your system">
              {all.map(([o, logo]) => (
                <label key={o}>
                  <input type="radio" name="os" checked={os === o} onChange={() => (choose(o), take(undefined), took(undefined))} />
                  <img src={`/library/graphics/${logo}.svg`} alt="" width={28} height={28} />
                  <b>{osName[o]}</b>
                  {machine.os === o && <small>This computer</small>}
                </label>
              ))}
            </div>
            {file ? (
              <div className="get-file">
                {list.length > 1 && (
                  <fieldset>
                    <legend>{here && machine.name ? `This looks like ${machine.name}` : 'Which one do you have?'}</legend>
                    {list.map((f) => (
                      <label key={f.url}>
                        <input type="radio" name="kind" checked={f === file} onChange={() => (take(f.url), took(undefined))} />
                        <b>{f.os === 'mac' ? f.arch === 'arm64' ? 'Apple silicon' : 'Intel' : kinds[f.kind]?.who}</b>
                        <span>.{f.kind}</span>
                      </label>
                    ))}
                  </fieldset>
                )}
                <a className="go" href={file.url} download aria-describedby="release-details beta-warning" onClick={() => took(file)}>
                  <ArrowDownToLine aria-hidden />
                  Download for {osName[os]}
                </a>
                <p id="release-details">
                  <strong>Version {release!.version} Beta</strong> · {amount(file.bytes)} <a href="/docs/whats-new">What’s new</a>
                  {file.os === 'windows' && <><br />Unsigned x64 installer</>}
                  {file.os === 'mac' && <><br />{file.arch === 'arm64' ? 'Apple silicon (M1 or newer)' : 'Intel Mac'} · Not notarized</>}
                </p>
                <p id="beta-warning" className="beta-note">
                  This beta may contain bugs. Back up important files. <a href="/support">Report an issue</a>
                </p>
                <div className="get-next" role="status">
                  {taken && (
                    <>
                      <b>After downloading</b>
                      <p>{kinds[file.kind]?.steps}</p>
                      {kinds[file.kind]?.line && <Line text={kinds[file.kind].line!(nameOf(file))} />}
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="get-file">
                <h2>
                  {!release && os === 'linux'
                    ? 'Linux gets the first version'
                    : here && machine.arm && files.length
                      ? 'Not for this chip yet'
                      : `${osName[os]} comes after Linux`}
                </h2>
                <p>
                  {here && machine.arm && files.length
                    ? 'This version runs on computers with an Intel or AMD chip. Yours has an ARM chip.'
                    : 'We build and try it on each system before we offer it. The release notes say when yours is ready.'}
                </p>
                <a className="go quiet" href="/docs/whats-new">
                  Release notes
                </a>
              </div>
            )}
          </div>
        </div>
      </Flow>
      <section className="wide kind-more get-know">
        <h2 data-in>What to expect</h2>
        <dl>
          {[
            ['First launch', 'Enter a display name and choose a theme. Open a project, Drafts or a template.'],
            ['Your files', 'Changes are saved locally. Keep a separate backup before moving your workspace to another computer.'],
            ['New versions', 'Click Update in the sidebar. Hyperflow picks the matching package and restarts. On 0.6.3 or earlier, update once from this page.'],
            ['Installer checks', 'Compare the SHA-256 checksum below. Windows builds are unsigned. Mac builds are ad hoc signed and not notarized.'],
            ['Offline work', 'Edit existing files offline. Fonts, initial simulator setup and remote models may need a connection.'],
            ['Agents', 'Use your own installed agent. Its provider may receive content and charge for usage.'],
          ].map(([name, text]) => (
            <div key={name} data-in>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      {release && (
        <section className="wide get-sums">
          <details>
            <summary>Check a file you downloaded</summary>
            <p>The SHA-256 sums of version {release.version}:</p>
            <p><a href={`https://github.com/avriyyy/hyperflow/releases/download/v${release.version}/SHA256SUMS`}>Download SHA256SUMS</a></p>
            <dl>
              {release.files.map((f) => (
                <div key={f.url}>
                  <dt>{nameOf(f)}</dt>
                  <dd>
                    <code>{f.sha256}</code>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </section>
      )}
    </Frame>
  )
}
