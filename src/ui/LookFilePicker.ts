// Asks for another book's travelbook.json through a hidden file input and gives its text. A cancelled pick gives
// null; a file that cannot be read gives '' so it reads as "not a Travel Book file".

export function pickLookFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.hidden = true
    const done = (text: string | null) => { input.remove(); resolve(text) }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) { done(null); return }
      file.text().then(done, () => done(''))
    })
    input.addEventListener('cancel', () => done(null))
    document.body.appendChild(input)
    input.click()
  })
}
