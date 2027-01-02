# Crate Dig

It's a Spicetify extension that is Tinder for songs.

![Crate Dig](preview.png)

Play a song, click the record icon in the top bar, and start swiping.

## What it does

- Plays part of a song so you can keep it or pass
- Mixes songs close to your taste with artists that are new to you
- Saves the songs you keep to a playlist in a Crate Dig folder
- Lets you go back if you swiped wrong
- Shows an artist once you've kept 5 of their songs
- Has badges to unlock
- Makes an image of your taste to share with friends, with your name and picture
- Keeps each Spotify account separate

## Install

Put `crateDig.js` in your Extensions folder:

- Windows: `%appdata%\spicetify\Extensions`
- macOS and Linux: `~/.config/spicetify/Extensions`

Then run:

```
spicetify config extensions crateDig.js
spicetify apply
```

### Auto updates

If you want new versions without downloading them yourself, use `crateDigLoader.js` instead. Put it in the same folder, then run:

```
spicetify config extensions crateDig.js-
spicetify config extensions crateDigLoader.js
spicetify apply
```

It downloads the latest `crateDig.js` from this repo and runs it every time Spotify starts.

# One-line install

Windows (PowerShell):

```
iwr -useb https://raw.githubusercontent.com/theusaoftheworld/crate-dig/main/installation/install.ps1 | iex
```

macOS and Linux:

```
curl -fsSL https://raw.githubusercontent.com/theusaoftheworld/crate-dig/main/installation/install.sh | sh
```

This installs the auto-updating loader, which downloads and runs the latest version each time Spotify starts.

## Controls

| Do this | Button or drag | Key |
|---|---|---|
| Keep | Keep, or drag right | Right arrow |
| Pass | Pass, or drag left | Left arrow |
| Pause or play | Pause | Space |
| Go back | Go back | Backspace |
| Close | Close | Esc |

## Good to know

- Songs play through your normal player, so they replace your queue and can show up in your listening history.
- If Spotify has no genres for an artist, their name is sent to MusicBrainz to look them up.
## License

MIT
