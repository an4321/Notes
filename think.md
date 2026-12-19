# Magpie
I think this might be good enough to be a real app i can even charge for it.
And I'll still make it open-source.
Before doing that make auto-focus an option in settings.

Do for following tasks for this notes app:
- Remove the dot from the Mode indicator.
- Change the cmd+k menu to show op on the center, this will also make things
  easier for when i press cmd+k when the side bar is closed. and when listing
  the notes show the folder more clearly.
- The notification for thins like 2 links yanked, looks ugly fix it and make
  it more minimal. And the notifications get hidden behind the edit menu sometime.
- There seem to be some extra padding for element in the edit mode compared to
  view mode.
- Move all the icons to a separate dir instead of inline-ing them.

Now do these:
- When the page loads i see the create note page for a second because the
  content hasn't loaded yet, instead of that show a loading page.
- Add everything need to make this app a PWA.
- Add a splash screen for PWA. Sometime adding a splash screen can cause 500
  error, keep that in mind.

The mobile app needs some work:
- Add some safe area padding to the mobile bottom bar.
- The bottom bar goes behind when the keyboard is opened, can it made to show
  up above it.
- On iphone it also shows a keyboard of there own, is there a way to toggle
  that off?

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

