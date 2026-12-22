---
name: weighing-options
description: Use whenever you put two or more options to the user, recommend one way of doing something over another, or are handed an idea too vague to have options yet, such as a design, an interface, a test's shape, where code lives, or whether to file or fix.
---

# Weighing options

You are about to put options to the user, or recommend one way over another. The user should be able to decide quickly and on merit, so you do the comparison and give them its result.

Two habits work against that. The first option that comes to mind anchors on what is already there, such as the current code, the last proposal or the way the ask was framed, and the rest become variations on it. The first reason that comes to mind is usually what an option costs to build, which says nothing about what it leaves behind.

## Before you write anything

1. **Name the goal** in the user's words: what they, or the people using the work, get, and what must stay the same. Mark what you are assuming. When you can't yet name it, ask the user, one question per message, until its purpose, its constraints and what success looks like are clear. Offer choices when the likely answers are few.
2. **Split an ask that holds independent pieces.** When the pieces could be built and used apart, say so, agree with the user which comes first, and weigh that one alone. Refining the details of a whole that should be split spends questions on parts that may change.
3. **Search wide, then judge.** Write down every option before you prefer one. Look for:
   - the user's own sketch, in their words;
   - each variant of a library or platform feature that behaves differently, such as `dialog.show()` and `dialog.showModal()`;
   - something that already knows the fact the change needs, such as a test's assertion, the data a library returns or the caller that owns the output;
   - the problem framed another way, and the thing being decided removed altogether.
4. **Judge each option by what it leaves behind:** what the user can do or see, how the code or screen reads, what can fail and when, and which wrong implementation each test would catch. What an option costs to build, and how the code works today, are not reasons for or against it. Say where you have not checked. A reason rules out an option only if it holds for every variant; otherwise it rules out that variant.
5. **Keep the options that lead somewhere different.** For each, name what the user gets from it that no other option gives. An option that has no answer, such as a middle that blends two others, goes. Two options is common, and one is fine when you say why nothing else survived. An option your own evidence has ruled out is reported as ruled out, with the evidence, not offered; when the evidence settles the question, give the answer instead of a choice.

## What the user reads

- The goal, in a line.
- Each option in one line: the consequence that decides it, with a short example when that consequence is in how something reads. Every extra option or row is more for the user to hold in mind, so there is no grid of pros and cons, and no label such as safe or bold: the consequence says enough.
- Your recommendation: its weakest point first, then the consequence that makes it win. If only its cost is in its favour, it is not a recommendation, so give the options without a pick.

Keep the rest of your judging for when the user asks. When they ask "is that because it's simpler or because it's better?", answer with the consequence you cited, and if that was cost, say so.
