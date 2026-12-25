<!-- generated-by: gsd-doc-writer -->
# Deskmind: meeting notes to assigned tasks, without sending the meeting anywhere

**Category: #workplace-efficiency** · [Live app](https://deskmind.amplify.app) · [Code](https://github.com/sumitkumarraju/deskmind) · [Demo video](https://youtu.be/6aPMeYciY0s)

Every team has the same five minutes at the end of a meeting. Someone asks "so who is doing what?", someone else scrolls back through their notes, and a week later a promise comes up again because nobody wrote it down with a name and a date next to it. AI meeting assistants solve this well, but they work by sending the recording or transcript to a model provider. For a lot of small teams that is the end of the conversation: their meetings cover customers, pricing and people, and they are not allowed to paste them into a third-party AI tool.

That is the user we built Deskmind for: the person who runs the weekly standup or planning call for a small team, takes the notes, and then has to turn those notes into a task list before the next meeting starts. In our sample workspace that is a team of four (Priya, Tomas, Marco and Amara) planning a demo and an offsite. They need the same "who, what, by when" list an AI assistant would give them, but the meeting itself has to stay on their own machine.

## What we built

Deskmind is a team workspace. You paste a transcript (Zoom, Teams, Meet, WebVTT, SRT or plain notes), import a file, or record the meeting in the browser. A few milliseconds later you get actions with an owner, a due date and a priority, plus the decisions and open questions. You review them and drop them onto a board.

The core is an extraction engine we wrote ourselves in TypeScript, with no ML or NLP libraries. It resolves "I'll" to the speaker and "you" to the person being addressed, parses relative dates like "end of month" or "by the 5th", and matches names against the team roster. Each sentence is labelled action, decision, question or info by our own classifier: a softmax model over hashed features, trained with our own training script on 2,243 sentences we wrote, then quantized to int8 and calibrated. The weights file is about 86 KB and runs in a Web Worker. A 2,000-word transcript takes a median of 6.5 ms.

On our 8 held-out transcripts, the full pipeline scores action F1 0.8916 (precision 0.8315, recall 0.9610), owner accuracy 0.9324 and due-date accuracy 1.0. We wrote those transcripts ourselves and they are cleaner than real recorded meetings, so we treat the numbers as a regression benchmark, not a claim about every meeting.

Recording runs Whisper models in the browser: the encoder on WebGPU where there is one, WebAssembly otherwise. The recording is cut at pauses and each piece is transcribed while people are still talking, so only the last piece is left when you press Stop. In Chrome on our M5 laptop, with the models already cached, English and Hinglish tasks were on screen within about half a second of Stop. English, Hindi, Hinglish and Spanish came out well in our small tests, Japanese and Chinese need checking, and Tamil, Bengali and Telugu are not good enough to rely on; the README has the numbers. Tasks always come out in English, but people should not have to read their own meeting in a second language, so one switch shows the transcript as it was spoken, in English, or both. While you record, a "gap coach" asks the questions you would otherwise forget: who owns this, by when? Commitment memory flags promises that slip across meetings, and decision drift points out when this week's decision reverses last week's.

Meeting audio and transcripts never leave the device, and there is no AI provider and no paid AI API anywhere in the app. AWS is used for one thing: team sync. Amplify Gen 3 gives us hosting, sign-in, and a managed Postgres database with row-level security. Only structured outcomes are stored there: teams, members, tasks (title, owner, due date, priority, status, blockers, source note title) and decisions. The schema has no column for a note body, a transcript or audio. We checked this on the deployed app: a task added in one browser arrives in a second one after signing in, a teammate sees it only after joining with the team code, and a signed-out caller is refused.

## The aha moment

Our best moment came from a bug that produced no error at all. When we first ran Whisper on a long recording, the transcript looked fine. Then we ran our engine on it and one of the expected actions was missing. A whole sentence had disappeared: "pricing deck by Friday ... Marco should book the venue" had been dropped where one 30-second chunk met the next. Nothing failed and the text still read naturally. Turning on `return_timestamps` let the library line the chunks up properly, and the sentence came back.

The lesson was that the engine is a good test of the speech model. A clean-looking transcript is not the same as a complete one, and we only noticed because a missing task is obvious in a way a missing sentence is not.

It happened again while we were filming the demo video. We played five spoken sentences into the app and four came back. The missing one was "We decided to ship the new onboarding in January", and it was missing every time. Two sentences had landed in one piece of sound, and the small English model stopped at the pause between them. Turning timestamps off made it worse. What worked was simple: when a piece has too few words for its length, Deskmind now cuts it at its longest pause and listens to both sides again.

The same habit caught a privacy leak we had not planned for. By default the speech library downloads its 27 MB WebAssembly runtime from a public CDN. No meeting data went with it, but "nothing leaves the device" should mean the network tab is boring, so we now serve that file ourselves.

## A resource that helped

We built the backend with the `aws-amplify` skill from the AWS Agent Toolkit, and it saved us from at least one real mistake. Our first instinct for "team members can see each other" was a policy on the members table that reads the members table. The skill's policy reference warns that this recurses, and shows the fix: a small security-definer function in a private schema that returns only the caller's own team ids, which every policy then uses. We tested the result with two throwaway users and a signed-out caller: before joining, the second user sees zero tasks and cannot write; after joining with the code, it sees the team's task; the signed-out caller is refused. Our [Agent Toolkit log](https://github.com/sumitkumarraju/deskmind/blob/master/docs/proof/agent-toolkit-log.md) shows the skill being installed and used at each step.

For the classifier, the temperature-scaling method from Guo et al., "On Calibration of Modern Neural Networks" (ICML 2017), is why the confidence scores in the review panel mean something. Our expected calibration error on the dev set is 0.0092.

**A tip for other builders:** run the skill's own checks against your deployed app, not only the local one. We ran its policy test with two throwaway users on AWS before trusting row-level security with anyone's data, and deleted them afterwards.

## What we learned and would do differently

**Keep the evaluation set blind.** Our first end-to-end run scored action F1 0.7035. We read the errors, added general rules (filtering acknowledgements, headings and recap sentences, for example) and got to 0.89. Each rule has its own unit tests on sentences we wrote, but we chose them while looking at the eval errors, so the number is optimistic. Next time we would write a second held-out set before touching any rules.

**Data beat thresholds.** The classifier was giving clear commands like "Book the venue for the offsite" a 6% action score. Rather than add a confidence floor, we wrote 600 more training sentences focused on imperatives and decisions and retrained. That sentence now scores 98%. The trade-off was real, though: decision recall went from 0.70 to 0.83 while action precision dropped a little on messy lowercase speech-to-text.

**Whisper does not know who is speaking.** A recorded "I'll fix it" has no speaker label, so the owner stays empty. Speaker separation is the biggest gap in the recording flow.

**Start the cloud account on day one.** Our account sign-up was not finished when we reached the backend, and every cloud call was refused. The local Gen 3 stack let us build and test the whole backend anyway, but we would set up the account before writing any code.

## What it costs to run

Inference runs on the user's device, so there is no per-meeting cost. AWS serves a static app and stores small rows of outcomes for signed-in teams.

It costs us **$0 per month on the Amplify Basic plan.** That plan is never billed: when an allowance runs out, that resource pauses until the next month. The allowance to watch is the 100 GB of transfer, because a new visitor who records downloads about 100 MB of speech models once. That is room for roughly 1,000 new recording visitors a month.

The speech models are downloaded from Deskmind's own site the first time someone records, then cached by the browser: about 100 MB for English, 125 MB more for Hindi and Hinglish, and up to 252 MB more for other languages. Only the models come down that way; no audio goes up.

Try it at **https://deskmind.amplify.app**. You do not need an account: open the demo meeting, or press Record and talk.

*Made for the AWS Amplify Your Ideas Competition.*
