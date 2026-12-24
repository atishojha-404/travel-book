// How to get photos out of Google Photos and into the app. Google's screens change, so the steps are told loosely; it is
// part of the app and works without internet, and the two addresses are only links to press.
import type { RefObject } from 'react'
import { FileArchive, FolderOpen } from 'lucide-react'
import { canPickFolder } from '../platform/folder'
import { OPEN_FOLDER } from './ChangeFolderDialog'
import { Button, Modal } from './kit'

export const GOOGLE_PHOTOS = 'Photos in Google Photos?'
export const CHOOSE_ZIP = 'Choose the zip'

interface Props {
  onClose(): void
  /** Both straight from the press: the browser only shows its chooser then. */
  onChooseZip(): void
  onOpenFolder(): void
  returnFocusTo: RefObject<HTMLElement | null>
}

const Site = ({ to }: { to: string }) => <a href={`https://${to}/`} target="_blank" rel="noreferrer">{to}</a>

export function GoogleGuide({ onClose, onChooseZip, onOpenFolder, returnFocusTo }: Props) {
  const folders = canPickFolder()
  return (
    <Modal labelledBy="google-title" className="tb-google" data-testid="google-guide" onClose={onClose} returnFocusTo={returnFocusTo}>
      <h2 id="google-title">{GOOGLE_PHOTOS}</h2>
      <div className="tb-google__text" tabIndex={0} role="region" aria-label="How to bring them in">
        <p>This app works without an account and can&apos;t reach your photos there. So you download them first, and then choose them here. Google changes its pages now and then: the words may differ a little from these.</p>
        <h3>One album, or some photos</h3>
        <ol>
          <li>Open <Site to="photos.google.com" /> in a browser, best on a computer.</li>
          <li>Open the album, or select the photos you want.</li>
          <li>In the menu (three dots), choose to download them.</li>
        </ol>
        <p>Several photos come as a zip file. A large album may come as more than one.</p>
        <h3>Many albums at once</h3>
        <ol>
          <li>Open <Site to="takeout.google.com" />, Google&apos;s page for downloading what you keep with them.</li>
          <li>Untick everything, then tick only Google Photos, and in it only the albums of your trip.</li>
          <li>Choose .zip as the kind of file. A larger file size gives fewer parts.</li>
          <li>Google tells you when it is ready, which can take hours or longer. Download every part.</li>
        </ol>
        <h3>Then, here</h3>
        <ul>
          <li>Press <strong>{CHOOSE_ZIP}</strong>. If there are several parts, choose them all together. You don&apos;t need to unpack them.</li>
          {folders && <li>Unpacked already, or very large? Press <strong>{OPEN_FOLDER}</strong> and choose the folder. Leave the small .json files beside the photos: Google puts dates and places in them.</li>}
        </ul>
        <h3>On a phone</h3>
        <ul>
          <li>Photos that are on the phone itself need no download: press <strong>Choose photos</strong> on the start screen.</li>
          <li>For a few others, open them in the Google Photos app and look in the menu for a way to save them to the phone. Then press <strong>Choose photos</strong>.</li>
          <li>For a whole album, use one of the two ways above. The zip is most often in the phone&apos;s Downloads.</li>
        </ul>
      </div>
      <div className="tb-dialog-actions">
        <Button onClick={onClose}>Close</Button>
        {folders && <Button icon={<FolderOpen />} onClick={onOpenFolder}>{OPEN_FOLDER}</Button>}
        <Button variant="primary" icon={<FileArchive />} onClick={onChooseZip}>{CHOOSE_ZIP}</Button>
      </div>
    </Modal>
  )
}
