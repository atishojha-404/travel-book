// Installing the app, offered below everything else on the start screen. Its place is there before the browser says
// that it can be done, so that nothing moves.
import { MonitorDown } from 'lucide-react'
import { install as real, useInstall, type Install } from '../offline/install'
import { Button } from './kit'

export function InstallOffer({ install = real, trips }: { install?: Install; /** How many trips this browser keeps. */ trips: number }) {
  const state = useInstall(install)
  if (state === 'no') return null
  if (state === 'hint') {
    return (
      <p className="tb-hint tb-install">
        To install: Share, then Add to Home Screen.
        {trips > 0 && ' The installed app keeps its own trips, and won\'t show those you have here: finish them in this browser, or press Save in each and keep your photos.'}
      </p>
    )
  }
  return (
    <div className="tb-install">
      {state === 'button' && <Button variant="ghost" size="sm" icon={<MonitorDown />} onClick={() => void install.install()}>Install app</Button>}
    </div>
  )
}
