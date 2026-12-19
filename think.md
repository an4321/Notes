# Magpie
I think this might be good enough to be a real app i can even charge for it.
And I'll still make it open-source.
Before doing that make auto-focus an option in settings.

Now do these:
- Add everything need to make this app a PWA.
- When the page loads i see the create note page for a second because the
  content hasn't loaded yet, instead of that show a loading page.
- Add a splash screen for PWA. Sometime adding a splash screen can cause 500
  errors, keep that in mind.

The mobile part needs some work:
- The fonts might be too small, because of this small font the app zoom in a
  little bit and i don't want any zooming to be allowed.
- Add some safe area padding to the mobile bottom bar. The bottom bar goes
  behind when the keyboard is opened, can it made to show up above it.
- On iphone it also shows a keyboard of there own, is there a way to toggle
  that off? Just say no if its not possible.

Next:
- The MarkdownEditor component is too big, maybe split it into separate files.
- When i click in normal mode and it starts edit mode i also want it to center
  my screen content.
- When i press esc it brings me back to the my last mode, that's not what i
  want, if i am in visual mode i press esc to exit it.
- Does the app load all notes at once?
- how do i enable pasting images?
- In vim mode can i bind shift+h & shift+l to ^ & $
- In vim mode when execute bind like c-d, c-u & G, can i make it auto-center
  the content so that its nicely visible.
- Update the login page with app info and sales pitch.
  In prod ill have both google & pass auth.
- Turns this into a sass, with a single $2 / month charge.


Achieved Thoughts:
- I think using google drive is great, but its too much for now.
  Im not going to think about it any more it a dead-end.

