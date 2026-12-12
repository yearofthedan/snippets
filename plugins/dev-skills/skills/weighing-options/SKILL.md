---
name: weighing-options
description: Use whenever you put two or more options to the user, or recommend one way of doing something over another — a design, an interface, a test's shape, where code lives, whether to file or fix.
---

# Weighing options

A recommendation is decided before it is written down. It anchors on what is already there, such as the current code, the last proposal or the framing of the ask, so the options offered are small variations on it, and the reason given is whichever came to mind first, usually what an option costs to build. These steps widen the search before any judging, compare the options on what each leaves behind, and show the user only what they need to decide.

## Find the options

1. **State the goal** in the user's words: what they or the people using the work get, and what must stay the same. Where they have not said, say that you are assuming it.
2. **Generate the options before judging any.** Write the list down before preferring one, so the preference does not trim it. The list holds:
   - the user's own sketch, when they gave one, in the vocabulary they used;
   - each variant of a platform or library feature that behaves differently, such as `dialog.show()` and `dialog.showModal()`, rather than the feature as one option;
   - one option found by asking what already knows the fact the change needs, such as a test's own assertion, the data a library returns or the caller that owns the output, before inventing a way to ask for it;
   - the problem framed another way, and the thing being decided removed altogether.

## Judge them

3. **Ask every option the same questions:** what the user, or the people using the work, can do or see; how the code, block or screen reads; what failure it allows, and in which state; which cases the tests must cover, and the wrong implementation each one catches; and what it costs to build, measured rather than guessed. Cost is not a reason for or against an option. An answer you have not checked says so. A fact about the present, such as that something already shipped or that the code around it works this way, answers none of them: it describes the state, and says nothing about what an option leaves behind.
4. **Rule an option out only on a reason that applies to every variant of it.** A reason true of one variant rules out that variant.
5. **Keep an option only if it leads somewhere no other option does.** Name what the user would get from it that the others don't give. An option that can't answer that, such as a middle that blends two others, or a reframing that did not survive step 3, is cut. The count is whatever survives: two is common, and one is fine when you say why nothing else did.

## Show them

6. **Give each option one line: the consequence that decides it**, with a short example where that consequence is in how something reads. The comparison is your work. A grid of pros and cons hands it back to the user, and every option added multiplies what they have to hold in mind. The consequence is the option's only label, so it carries none such as safe, bold or conservative. Keep the rest of what step 3 found for when the user asks.
7. **Recommend one, giving its weakest point before why it wins.** The why cites a consequence other than cost. A recommendation that can cite none is not one: put the options to the user without a pick.

## When the user asks why

"Is that because it's less complex or because it's better?" is answered by the consequence the recommendation cites. If that is cost, the recommendation was cost, and says so.
