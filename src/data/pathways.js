// 8 cognitive pathway scenarios.
// Fields: id, timeline ('ms' = approximate measured latencies | 'schematic' = order only, not milliseconds),
// title, scenario_sentence, steps[]{region_ids[], approx_ms, what_happens, plain, why_it_matters, evidence_or_method}, accuracy_caveats, caveat_plain.
// `plain` / `caveat_plain` are the beginner level shown by default (no abbreviations, everyday region names);
// `what_happens` / `accuracy_caveats` keep the terms and are shown under "More".
// Source: research/research.json (mechanically transcribed 2026-09-06), then hand-edited.
export const PATHWAYS = [
  {
    "id": "recognize_face",
    "timeline": "ms",
    "title": "Recognizing a Face",
    "scenario_sentence": "You glance across a crowded room and instantly recognize a friend's face.",
    "steps": [
      {
        "region_ids": [
          "v1"
        ],
        "approx_ms": 55,
        "what_happens": "The face reaches primary visual cortex via the retina and thalamus, which pulls out edges, contrast and orientation in a retinotopic map.",
        "plain": "Light from the face reaches the main vision area at the back of the brain. It picks out simple edges and contrasts first.",
        "why_it_matters": "This is the first cortical stage of seeing anything: without intact V1, no conscious visual image of the face can form.",
        "evidence_or_method": "Human visual evoked potential (C1 component) and macaque LGN/V1 latencies (~20-30ms onset in monkeys; longer human conduction distance implies ~50-70ms).",
        "evidence_tier": "human_direct",
        "tier_reason": "Human C1 visual evoked potential; macaque data only backs the conduction estimate."
      },
      {
        "region_ids": [
          "v4"
        ],
        "approx_ms": 95,
        "what_happens": "Ventral-stream area V4 refines colour and mid-level shape, starting to lift the face's form off the background.",
        "plain": "The colour vision area adds colour and rough shape, so the face starts to stand out from the room.",
        "why_it_matters": "Builds the shape/color scaffolding that face-specific processing depends on.",
        "evidence_or_method": "Macaque V4 shape/color-tuned single-unit response timing; precise human latency is inferred, not directly measured non-invasively.",
        "evidence_tier": "animal_inferred",
        "tier_reason": "Macaque V4 single-unit timing; the human latency is inferred, not measured."
      },
      {
        "region_ids": [
          "ffa"
        ],
        "approx_ms": 170,
        "what_happens": "The fusiform face area encodes the face's structure holistically, separating it from other object categories.",
        "plain": "The face area recognises the pattern as a face: one whole, not separate eyes, nose and mouth.",
        "why_it_matters": "This is the brain's dedicated specialization for face shape — damage here causes prosopagnosia even with otherwise normal vision.",
        "evidence_or_method": "N170 ERP component (occipito-temporal electrodes); simultaneous fMRI-EEG points to the fusiform gyrus/FFA as a primary, though likely not the sole, contributor (Gao et al., 2019, Psychophysiology), with the occipital face area and superior temporal sulcus also implicated.",
        "evidence_tier": "human_direct",
        "tier_reason": "Human N170 ERP with simultaneous fMRI-EEG source work (Gao et al., 2019)."
      },
      {
        "region_ids": [
          "hippocampus",
          "amygdala"
        ],
        "approx_ms": 300,
        "what_happens": "The medial temporal lobe matches the identity against stored memories while the amygdala tags its emotional significance.",
        "plain": "The memory hub checks the face against faces you know, and the emotion hub marks how much this person matters to you.",
        "why_it_matters": "Recognizing THAT something is a face and recognizing WHO it is are separable steps that can be selectively impaired independently.",
        "evidence_or_method": "fMRI studies of familiar-face recognition implicate medial-temporal/hippocampal regions; timing is estimated from MEG/intracranial familiarity effects rather than one sharp ERP marker.",
        "evidence_tier": "estimated",
        "tier_reason": "Human fMRI locates the stage, but the 300 ms figure is estimated."
      },
      {
        "region_ids": [
          "vmpfc_ofc",
          "dlpfc"
        ],
        "approx_ms": 400,
        "what_happens": "Prefrontal regions fuse identity and emotional tag into a conscious, nameable recognition: 'that's my friend Alex'.",
        "plain": "Areas at the front put it all together into a thought you could say out loud: “That’s my friend Alex.”",
        "why_it_matters": "This step converts a visual/memory match into a usable, reportable social recognition.",
        "evidence_or_method": "fMRI/EEG studies of person-identification implicate prefrontal integration; this final stage is the least precisely time-locked step in the sequence.",
        "evidence_tier": "estimated",
        "tier_reason": "Human fMRI and EEG support the stage; its timing is the least time-locked."
      }
    ],
    "accuracy_caveats": "Millisecond values are group averages from lab EEG/MEG/fMRI tasks, not measurements of one real glance. The N170 (step 3) marks detecting a face, not knowing whose it is; steps 4-5 are estimates, not established components.",
    "caveat_plain": "Times are rough averages from lab studies, not a measurement of one real glance. The last two steps are educated guesses."
  },
  {
    "id": "recall_word",
    "timeline": "ms",
    "title": "Recalling a Word or Name",
    "scenario_sentence": "You try to remember the name of an old classmate.",
    "steps": [
      {
        "region_ids": [
          "dlpfc",
          "ppc"
        ],
        "approx_ms": 200,
        "what_happens": "A retrieval cue ('what was her name?') starts a strategic search run by prefrontal and parietal control regions.",
        "plain": "A question like “what was her name?” starts a search, steered by planning areas at the front and side of the brain.",
        "why_it_matters": "Retrieval is an active search process that can succeed, fail, or stall — as in the 'tip-of-the-tongue' state.",
        "evidence_or_method": "fMRI studies of directed memory search show dorsolateral prefrontal and parietal engagement during retrieval effort.",
        "evidence_tier": "estimated",
        "tier_reason": "Human fMRI shows the search; the 200 ms onset is an estimate."
      },
      {
        "region_ids": [
          "hippocampus"
        ],
        "approx_ms": 400,
        "what_happens": "The hippocampus performs pattern completion: a partial cue reactivates the full memory trace spread across cortex.",
        "plain": "The memory hub uses the small clue to bring back the whole memory, the way one note can bring back a song.",
        "why_it_matters": "This computation lets a small hint (a face, a context) unlock a whole memory.",
        "evidence_or_method": "Computational memory models (Marr, 1971; O'Reilly & McClelland, 1994) and hippocampal lesion/imaging studies; exact human timing is inferred from ERP 'old/new' effects, not measured directly for this specific computation.",
        "evidence_tier": "estimated",
        "tier_reason": "Computational models and lesion work; the human timing is inferred, not measured."
      },
      {
        "region_ids": [
          "dlpfc",
          "hippocampus"
        ],
        "approx_ms": 450,
        "what_happens": "Prefrontal cortex produces a familiarity signal ('I know this person') that can arrive before the hippocampus has finished full recollection.",
        "plain": "A feeling of “I know this person” can arrive before the name itself does.",
        "why_it_matters": "Familiarity and full recollection are dissociable memory processes with different reliability.",
        "evidence_or_method": "Frontal/early old-new ERP effect (the FN400) associated with familiarity, roughly 300-500ms post-cue (Rugg & Curran, 2007 review); the frontal scalp signal is why this step names prefrontal cortex rather than a subcortical relay.",
        "evidence_tier": "human_direct",
        "tier_reason": "Human frontal old/new ERP, 300-500 ms (Rugg & Curran, 2007)."
      },
      {
        "region_ids": [
          "ppc"
        ],
        "approx_ms": 650,
        "what_happens": "If retrieval succeeds, a later parietal signal marks full recollection, recovering the specific context.",
        "plain": "If the search works, the details come back too: where you met, what you were doing.",
        "why_it_matters": "Distinguishes vague familiarity from rich, detailed remembering, explaining why some memories 'come back in a flash' with context and others stay vague.",
        "evidence_or_method": "Parietal old/new ERP effect, roughly 500-800ms post-cue, associated with recollection (Rugg & Curran, 2007).",
        "evidence_tier": "human_direct",
        "tier_reason": "Human parietal old/new ERP, 500-800 ms (Rugg & Curran, 2007)."
      },
      {
        "region_ids": [
          "broca",
          "wernicke"
        ],
        "approx_ms": 800,
        "what_happens": "Language areas turn the retrieved concept into the actual word or name and ready it for speech.",
        "plain": "Language areas turn the remembered idea into the actual word, ready to say.",
        "why_it_matters": "This lexical-retrieval step is exactly where 'tip-of-the-tongue' failures happen — the concept/face can be known without accessing its word form.",
        "evidence_or_method": "Tip-of-the-tongue research (Brown & McNeill, 1966) and neuroimaging implicating left insula/frontal regions in successful word-form retrieval.",
        "evidence_tier": "estimated",
        "tier_reason": "Human tip-of-the-tongue work names the stage; 800 ms is an estimate."
      }
    ],
    "accuracy_caveats": "Retrieval timings are averaged ERP windows, not checkpoints, and they shift enormously with how well-learned the memory is. Broca's and Wernicke's areas are labelled the classic way for teaching only: word retrieval draws on a distributed fronto-temporo-parietal network (Tremblay & Dick, 2016).",
    "caveat_plain": "Times are rough lab averages and change a lot with how well you know the name. Real word-finding uses a wide network, not just two areas."
  },
  {
    "id": "fear_response",
    "timeline": "ms",
    "title": "Fear Response to a Sudden Threat",
    "scenario_sentence": "You spot what might be a snake on the path in front of you.",
    "steps": [
      {
        "region_ids": [
          "thalamus"
        ],
        "approx_ms": 20,
        "what_happens": "A crude, low-resolution version of the scene runs through the thalamus toward the amygdala on a fast subcortical shortcut.",
        "plain": "A rough, blurry version of what you see takes a fast shortcut through the relay station toward the emotion hub.",
        "why_it_matters": "This 'quick and dirty' route can trigger a protective reaction before you've consciously identified what you saw.",
        "evidence_or_method": "MEG gamma-band work reports thalamic/hypothalamic engagement roughly 10-20 ms after a threatening face (Luo et al., 2007, NeuroImage 34(2):839-847). A faster amygdala figure from the same method is left out: source-localising a small deep structure with MEG is contested, and the thalamo-amygdala shortcut is established by rodent tract-tracing and only inferred in humans.",
        "evidence_tier": "human_direct",
        "tier_reason": "Human MEG (Luo et al., 2007); deep-source localisation is contested."
      },
      {
        "region_ids": [
          "amygdala"
        ],
        "approx_ms": 80,
        "what_happens": "The amygdala evaluates that coarse input for threat and can already start a defensive response.",
        "plain": "The emotion hub checks that rough picture for danger and can start a reaction before you know what you saw.",
        "why_it_matters": "This speed advantage — acting before full visual analysis finishes — is thought to be adaptive: better a false alarm than a fatal delay.",
        "evidence_or_method": "Human intracranial amygdala recordings show responses to fearful faces beginning ~74-88ms post-stimulus (Méndez-Bértolo et al., 2016, Nature Neuroscience).",
        "evidence_tier": "human_direct",
        "tier_reason": "Human intracranial amygdala recordings, 74-88 ms (Mendez-Bertolo et al., 2016)."
      },
      {
        "region_ids": [
          "hypothalamus"
        ],
        "approx_ms": 150,
        "what_happens": "The amygdala engages the hypothalamus, which triggers the sympathetic fight-or-flight cascade: stress hormones, heart rate, blood to muscles.",
        "plain": "The body-control hub sets off fight-or-flight: stress hormones, a faster heartbeat, blood to the muscles.",
        "why_it_matters": "This converts a brain signal into the felt bodily experience of fear before you've consciously decided how to react.",
        "evidence_or_method": "Amygdala-hypothalamic-brainstem fear circuitry established mainly in animal lesion/stimulation studies (LeDoux and colleagues); precise human millisecond timing for this autonomic cascade is not directly measurable non-invasively and is estimated here.",
        "evidence_tier": "animal_inferred",
        "tier_reason": "Amygdala-hypothalamic fear circuitry from animal lesion and stimulation work."
      },
      {
        "region_ids": [
          "v1",
          "v4",
          "ffa"
        ],
        "approx_ms": 200,
        "what_happens": "In parallel, the slower cortical 'high road' finishes the detailed analysis: real snake, or curved stick?",
        "plain": "Meanwhile the slower, detailed route through the vision areas works out: real snake, or a curved stick?",
        "why_it_matters": "This slower but more accurate pathway can override or confirm the fast amygdala-driven alarm.",
        "evidence_or_method": "Standard visual object-recognition timing; full object categorization ERP effects typically emerge ~150-250ms.",
        "evidence_tier": "estimated",
        "tier_reason": "Generic human object-recognition ERP window, not a measurement of this scene."
      },
      {
        "region_ids": [
          "vmpfc_ofc",
          "acc",
          "insula"
        ],
        "approx_ms": 350,
        "what_happens": "If the detail says harmless, ventromedial prefrontal cortex helps damp the amygdala down while insula and ACC register the bodily signals.",
        "plain": "If it is only a stick, the front of the brain helps calm the emotion hub, while other areas notice your racing heart.",
        "why_it_matters": "This regulation step is impaired in some anxiety disorders — an overactive amygdala without adequate prefrontal 'braking' can produce persistent or excessive fear.",
        "evidence_or_method": "vmPFC-amygdala functional connectivity and its role in fear regulation/extinction is documented in human fMRI (e.g., Phelps et al., 2004, Neuron), though exact millisecond timing of this regulatory step is not precisely established.",
        "evidence_tier": "estimated",
        "tier_reason": "Human fMRI supports the regulation; its millisecond timing is not established."
      }
    ],
    "accuracy_caveats": "The fast subcortical 'low road' to the amygdala is established by tract-tracing in rodents and only inferred, and actively debated, in humans. The amygdala figure used here is the intracranial 74-88 ms onset; the hypothalamic and autonomic timings are extrapolated, not measured in humans.",
    "caveat_plain": "The fast shortcut is well shown in rats but only inferred, and still debated, in people. Some of the timings are estimates."
  },
  {
    "id": "making_decision",
    "timeline": "ms",
    "title": "Making a Decision",
    "scenario_sentence": "You're deciding between two snacks at a vending machine.",
    "steps": [
      {
        "region_ids": [
          "v1",
          "ppc"
        ],
        "approx_ms": 100,
        "what_happens": "Visual information about both options is processed and spatial attention is allocated to compare them.",
        "plain": "You see both snacks, and your attention moves between them so you can compare.",
        "why_it_matters": "You can't weigh options you haven't perceptually registered — attention determines what enters the decision process.",
        "evidence_or_method": "Standard visual latency (V1 ~50-70ms) plus parietal attention engagement.",
        "evidence_tier": "estimated",
        "tier_reason": "Standard visual latency plus parietal attention, combined rather than measured together."
      },
      {
        "region_ids": [
          "vmpfc_ofc"
        ],
        "approx_ms": 250,
        "what_happens": "Ventromedial prefrontal/orbitofrontal cortex gives each option a subjective value from past experience and current state.",
        "plain": "The value area gives each snack a “how much do I want it” score, based on past experience and how hungry you are.",
        "why_it_matters": "This 'common currency' computation lets you compare completely different things (candy vs. chips) on one internal value scale.",
        "evidence_or_method": "Single-neuron recordings in macaque OFC encoding relative subjective value (Padoa-Schioppa & Assad, 2006, Nature) and human fMRI value-correlate studies (Rangel and colleagues).",
        "evidence_tier": "animal_inferred",
        "tier_reason": "Macaque OFC single units for value; human fMRI carries no timing."
      },
      {
        "region_ids": [
          "dlpfc",
          "acc"
        ],
        "approx_ms": 300,
        "what_happens": "Dorsolateral prefrontal cortex holds the options in working memory while the ACC watches for conflict between close values.",
        "plain": "Planning areas keep both options in mind, and the mistake-checking area notices when they feel too close to call.",
        "why_it_matters": "Close-call decisions take measurably longer and engage more conflict-monitoring activity — why difficult decisions feel effortful.",
        "evidence_or_method": "ACC conflict-monitoring literature (Botvinick et al., 2001) and P300 latency increasing with decision difficulty.",
        "evidence_tier": "human_direct",
        "tier_reason": "Human P300 latency tracks decision difficulty; ACC conflict model (Botvinick, 2001)."
      },
      {
        "region_ids": [
          "striatum",
          "ppc"
        ],
        "approx_ms": 400,
        "what_happens": "Evidence for each option accumulates in striatal and parietal circuits (a drift-diffusion-like process) until one crosses a threshold.",
        "plain": "Evidence for each snack piles up until one side passes a tipping point.",
        "why_it_matters": "Explains the classic speed-accuracy tradeoff: rushing lowers the threshold and raises errors; deliberation raises accuracy at the cost of time.",
        "evidence_or_method": "Centro-parietal positivity ('CPP') tracks evidence accumulation to threshold, roughly 250-500ms depending on difficulty (O'Connell et al., 2012, Nature Neuroscience); drift-diffusion modeling (Ratcliff & McKoon, 2008).",
        "evidence_tier": "human_direct",
        "tier_reason": "Human centro-parietal positivity tracks evidence accumulation (O'Connell et al., 2012)."
      },
      {
        "region_ids": [
          "m1"
        ],
        "approx_ms": 500,
        "what_happens": "Once the threshold is crossed, primary motor cortex executes the chosen action and reaches for the snack.",
        "plain": "The movement area sends the command, and your hand reaches for the snack.",
        "why_it_matters": "This is the irreversible commitment point — before this, the 'decision' is still internally revisable.",
        "evidence_or_method": "Motor-evoked potential and reaction-time studies linking decision commitment to movement onset.",
        "evidence_tier": "estimated",
        "tier_reason": "Human reaction-time and motor-potential work, but nothing pins 500 ms."
      }
    ],
    "accuracy_caveats": "These figures come from simple two-alternative lab decisions. Real choices with more options, social context or higher stakes take much longer, and the numbers shift with difficulty and confidence.",
    "caveat_plain": "These numbers come from simple two-choice lab tasks. Real choices with more options or higher stakes take much longer."
  },
  {
    "id": "reading_sentence",
    "timeline": "ms",
    "title": "Reading a Sentence",
    "scenario_sentence": "You read the sentence: 'The tired cat sat on the...' and predict what comes next.",
    "steps": [
      {
        "region_ids": [
          "v1"
        ],
        "approx_ms": 60,
        "what_happens": "Visual cortex registers the basic shapes of the printed letters.",
        "plain": "The main vision area takes in the shapes of the printed letters.",
        "why_it_matters": "Reading starts as pure vision, before any letter or word knowledge is applied.",
        "evidence_or_method": "Standard V1 visual evoked potential latency.",
        "evidence_tier": "estimated",
        "tier_reason": "Standard V1 evoked-potential latency, quoted generically rather than measured for reading."
      },
      {
        "region_ids": [
          "ffa"
        ],
        "approx_ms": 180,
        "what_happens": "A patch of fusiform gyrus, the 'visual word form area', recognises the letter string as a familiar word shape whatever the font.",
        "plain": "A patch right next to the face area recognises the letters as a word you know, whatever the font.",
        "why_it_matters": "This is why skilled readers recognize whole familiar words almost instantly rather than sounding out every letter.",
        "evidence_or_method": "Visual word form area studies (Dehaene & Cohen, 2011, Trends in Cognitive Sciences) report word-selective responses in a ~150-200ms window, in a region adjacent to but distinct from the face-selective N170 source.",
        "evidence_tier": "human_direct",
        "tier_reason": "Human word-form responses in a 150-200 ms window (Dehaene & Cohen, 2011)."
      },
      {
        "region_ids": [
          "wernicke"
        ],
        "approx_ms": 400,
        "what_happens": "Wernicke's area and nearby temporal regions retrieve the word's meaning, and an unexpected next word leaves a distinctive signature.",
        "plain": "The word area finds what the word means. A surprising next word leaves a clear trace in the brain’s signals.",
        "why_it_matters": "Shows the brain actively predicts upcoming words from context rather than processing them in isolation.",
        "evidence_or_method": "N400 ERP component, peaking ~400ms, larger for semantically unexpected words (Kutas & Hillyard, 1980, Science).",
        "evidence_tier": "human_direct",
        "tier_reason": "Human N400 ERP peaking near 400 ms (Kutas & Hillyard, 1980)."
      },
      {
        "region_ids": [
          "broca"
        ],
        "approx_ms": 500,
        "what_happens": "Broca's area parses the sentence's grammar and, if you are reading aloud, prepares the articulation plan.",
        "plain": "The speech area works out the grammar of the sentence and, if you read aloud, plans how to say it.",
        "why_it_matters": "Grammar processing and speech planning are separable from word meaning — why Broca's aphasia patients understand meaning but struggle to produce fluent, grammatical sentences.",
        "evidence_or_method": "Syntactic ERP effects (e.g., P600, linked to grammatical reanalysis) and classic Broca's-aphasia lesion-symptom mapping.",
        "evidence_tier": "human_direct",
        "tier_reason": "Human P600 syntactic ERP plus classic aphasia lesion-symptom mapping."
      },
      {
        "region_ids": [
          "m1"
        ],
        "approx_ms": 600,
        "what_happens": "If reading aloud, primary motor cortex (orofacial region) executes the speech articulation.",
        "plain": "If you are reading aloud, the movement area moves your lips, tongue and jaw.",
        "why_it_matters": "Converts the linguistic plan into physical sound.",
        "evidence_or_method": "Standard motor execution timing following articulatory planning.",
        "evidence_tier": "estimated",
        "tier_reason": "Standard articulation timing; no measurement backs this step's 600 ms."
      }
    ],
    "accuracy_caveats": "This is one influential sequence; real reading also runs a parallel phonological route and can overlap or skip stages. The Broca/Wernicke split is labelled the classic way for teaching but modern aphasiology treats it as obsolete (Tremblay & Dick, 2016; Dronkers et al., 2007).",
    "caveat_plain": "This is one common account; real reading also runs a sound-based route at the same time. The two classic language areas are a teaching simplification."
  },
  {
    "id": "motor_skill_learning",
    "timeline": "schematic",
    "title": "Learning a New Motor Skill",
    "scenario_sentence": "You practice a new tennis serve over several training sessions.",
    "steps": [
      {
        "region_ids": [
          "dlpfc",
          "ppc",
          "m1"
        ],
        "approx_ms": 0,
        "what_happens": "Early attempts are slow and effortful: prefrontal and parietal control regions steer every part of the movement.",
        "plain": "Your first serves are slow and careful: planning areas steer every part of the movement.",
        "why_it_matters": "Explains why a brand-new skill feels mentally exhausting even though the movements themselves are simple — you're using effortful general-purpose control, not a specialized motor circuit yet.",
        "evidence_or_method": "Doyon et al. (2003, 2018) models of motor sequence learning describe an early 'fast learning' stage with strong prefrontal/associative involvement.",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: stage order from human motor-learning models, so the number is not time."
      },
      {
        "region_ids": [
          "cerebellum"
        ],
        "approx_ms": 5000,
        "what_happens": "The cerebellum compares the predicted sensory outcome against what happened and turns the mismatch into a correction.",
        "plain": "The balance and timing centre compares what you expected with what happened, and turns the difference into a correction.",
        "why_it_matters": "This trial-by-trial error correction is the core mechanism of motor learning — why immediate feedback speeds learning dramatically.",
        "evidence_or_method": "Cerebellar internal/forward-model theory of motor learning (Wolpert, Miall & Kawato, 1998, Trends in Cognitive Sciences).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: cerebellar forward-model theory, an account rather than a measured latency."
      },
      {
        "region_ids": [
          "striatum",
          "globus_pallidus"
        ],
        "approx_ms": 15000,
        "what_happens": "As the sequence gets reliable, control shifts toward the striatum, which encodes the whole thing as one learned chunk.",
        "plain": "As the serve gets reliable, the action-choice hub starts storing the whole movement as one chunk.",
        "why_it_matters": "This chunking is why a practiced serve eventually feels like one smooth motion rather than separate decisions.",
        "evidence_or_method": "Striatal associative-to-sensorimotor shift with automaticity, and action-sequence chunking (Yin & Knowlton, 2006, Nature Reviews Neuroscience; Graybiel, 1998).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: the associative-to-sensorimotor shift comes mainly from rodent recordings."
      },
      {
        "region_ids": [
          "substantia_nigra",
          "striatum"
        ],
        "approx_ms": 20000,
        "what_happens": "Dopamine from the substantia nigra reinforces the patterns that worked, strengthening the corticostriatal connections behind them.",
        "plain": "A chemical signal that means “that worked” strengthens the connections behind the good serves.",
        "why_it_matters": "This reward-based strengthening is why skills improve faster with clear success/failure feedback.",
        "evidence_or_method": "Nigrostriatal dopamine's role in reinforcement learning and corticostriatal plasticity (Schultz, 1998, and later studies).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: dopamine reinforcement signals established in monkey and rodent recordings."
      },
      {
        "region_ids": [
          "m1",
          "cerebellum"
        ],
        "approx_ms": 30000,
        "what_happens": "With enough practice the skill runs largely automatically, with minimal conscious prefrontal involvement.",
        "plain": "With enough practice the serve runs mostly on its own, without much conscious thought.",
        "why_it_matters": "Procedural memories are famously robust — they survive even severe declarative-memory damage, showing they are stored differently from facts and events.",
        "evidence_or_method": "Amnesic patient H.M. learned and retained new motor skills (e.g., mirror-tracing) at a normal rate despite no explicit memory of practicing them (Milner, 1962; Corkin, 1968).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: human amnesia cases show retention, but give no timing at all."
      }
    ],
    "accuracy_caveats": "Skill learning unfolds over sessions and weeks, so the numbers here are a SCHEMATIC animation order, not measured latencies. The fast/slow-stage model is broadly supported but simplified: real circuits overlap throughout learning rather than handing off cleanly.",
    "caveat_plain": "This happens over weeks, so the steps show order only, not real times. Real circuits overlap more than this neat hand-off suggests."
  },
  {
    "id": "attention_shift",
    "timeline": "ms",
    "title": "Shifting Attention to a Sudden Event",
    "scenario_sentence": "While driving, a ball suddenly rolls into the street ahead of you.",
    "steps": [
      {
        "region_ids": [
          "v1"
        ],
        "approx_ms": 60,
        "what_happens": "The sudden motion and contrast change registers in visual cortex as a salient, bottom-up event.",
        "plain": "The sudden movement jumps out in the main vision area before you have even thought about it.",
        "why_it_matters": "Sudden, high-contrast, moving stimuli automatically grab visual processing resources before you consciously 'decide' to look.",
        "evidence_or_method": "Standard early visual response latency (V1 ~50-70ms); subcortical salience circuits (superior colliculus/pulvinar, not separately modeled here) also contribute to this capture.",
        "evidence_tier": "estimated",
        "tier_reason": "Standard early visual latency, quoted generically rather than measured while driving."
      },
      {
        "region_ids": [
          "mt_v5"
        ],
        "approx_ms": 100,
        "what_happens": "MT/V5 rapidly computes the object's motion direction and speed.",
        "plain": "The motion vision area works out which way the ball is moving and how fast.",
        "why_it_matters": "Fast motion computation is essential for predicting where a moving hazard will be a moment from now, not just where it is.",
        "evidence_or_method": "MT/V5 motion-selective response latencies in primate electrophysiology, generally in the 80-120ms range.",
        "evidence_tier": "animal_inferred",
        "tier_reason": "Primate MT electrophysiology, 80-120 ms; the human latency is inferred."
      },
      {
        "region_ids": [
          "ppc"
        ],
        "approx_ms": 220,
        "what_happens": "Attention is captured and reoriented to the ball, visible as a lateralised signal over the opposite side of the scalp.",
        "plain": "Your attention snaps to the ball.",
        "why_it_matters": "This attention 'grab' is largely automatic and hard to suppress — it lets us react to sudden hazards even while focused on something else.",
        "evidence_or_method": "N2pc ERP component (attention-related lateralized negativity), peaking roughly 200-250ms post-onset (Eimer, 1996; Luck & Hillyard, 1994).",
        "evidence_tier": "human_direct",
        "tier_reason": "Human N2pc ERP, 200-250 ms (Luck & Hillyard, 1994; Eimer, 1996)."
      },
      {
        "region_ids": [
          "locus_coeruleus"
        ],
        "approx_ms": 250,
        "what_happens": "The locus coeruleus fires a phasic burst of noradrenaline, raising the gain of cortical circuits brain-wide.",
        "plain": "The alertness source sends a burst of a chemical signal across the brain, turning up the volume on everything.",
        "why_it_matters": "This is the neural basis of the sudden 'jolt' of alertness — a brief, brain-wide shift into a more vigilant mode.",
        "evidence_or_method": "Adaptive gain theory linking phasic locus coeruleus activity to attention/orienting and the P300 component (Aston-Jones & Cohen, 2005, Annual Review of Neuroscience) — based largely on animal electrophysiology, with human evidence more indirect (pupil dilation, fMRI proxies).",
        "evidence_tier": "animal_inferred",
        "tier_reason": "Locus coeruleus gain theory rests largely on animal electrophysiology (Aston-Jones & Cohen, 2005)."
      },
      {
        "region_ids": [
          "acc",
          "m1"
        ],
        "approx_ms": 350,
        "what_happens": "The anterior cingulate cortex helps override the ongoing action while motor cortex executes the braking.",
        "plain": "The mistake-checking area helps stop what you were doing, and the movement area presses the brake.",
        "why_it_matters": "This conflict-resolution/override step allows rapid, appropriate behavioral correction instead of continuing a now-inappropriate action.",
        "evidence_or_method": "ACC's role in action monitoring/override in conflict paradigms (Botvinick et al., 2001); driving-simulator studies cite additional reaction-time cost above pure perceptual latency for braking responses.",
        "evidence_tier": "estimated",
        "tier_reason": "Conflict model plus simulator reaction times; this step's 350 ms is estimated."
      }
    ],
    "accuracy_caveats": "This maps a lab attention-capture effect onto a real driving scene. Commonly cited brake-reaction times run roughly 0.7-1.5 seconds, so this region-by-region breakdown is illustrative, not a validated decomposition.",
    "caveat_plain": "This maps a lab attention test onto a real road. Real braking takes about a second, so this breakdown is an illustration."
  },
  {
    "id": "sleep_consolidation",
    "timeline": "schematic",
    "title": "Sleep and Memory Consolidation",
    "scenario_sentence": "You study for an exam in the evening, sleep, and remember the material better the next morning.",
    "steps": [
      {
        "region_ids": [
          "hippocampus"
        ],
        "approx_ms": 0,
        "what_happens": "While you study, the hippocampus binds new episodic traces fast, often in a single exposure.",
        "plain": "While you study, the memory hub quickly stores what you learn, often after a single go.",
        "why_it_matters": "This fast-binding capacity lets you learn new facts in minutes, but these fresh traces are initially fragile and hippocampus-dependent.",
        "evidence_or_method": "Complementary Learning Systems theory (McClelland, McNaughton & O'Reilly, 1995) — hippocampus as fast learner vs. neocortex as slow learner.",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: complementary-learning-systems theory, a framework rather than a measured latency."
      },
      {
        "region_ids": [
          "thalamus"
        ],
        "approx_ms": 3000,
        "what_happens": "In NREM slow-wave sleep the thalamus generates sleep spindles, brief ~12-15Hz bursts that gate out sensory input.",
        "plain": "In deep sleep, the relay station makes short bursts of activity and shuts out sounds and other input.",
        "why_it_matters": "Spindles are believed to open a temporal window that helps synchronize cortical and hippocampal activity for memory transfer.",
        "evidence_or_method": "Sleep spindle-memory correlations reviewed in Diekelmann & Born (2010, Nature Reviews Neuroscience).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: human spindle-memory correlations are real, but this spacing is not time."
      },
      {
        "region_ids": [
          "hippocampus"
        ],
        "approx_ms": 4000,
        "what_happens": "The hippocampus fires sharp-wave ripples: brief ~150-250Hz bursts that replay the day's activity patterns in compressed form.",
        "plain": "The memory hub replays the day’s activity, sped up, again and again.",
        "why_it_matters": "This replay is thought to be the literal mechanism by which the day's experiences get rehearsed for storage — a fast-forwarded highlight reel played to the rest of the brain.",
        "evidence_or_method": "Hippocampal sharp-wave ripple replay during sleep, extensively documented in rodents (Wilson & McNaughton, 1994, Science), with converging human intracranial/fMRI evidence.",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: replay established in rodents, with converging human intracranial evidence."
      },
      {
        "region_ids": [
          "hippocampus",
          "thalamus"
        ],
        "approx_ms": 4500,
        "what_happens": "Ripples lock onto cortical slow oscillations (~1Hz) and thalamic spindles, a triple coupling thought to time the transfer to cortex.",
        "plain": "These replays line up with slow brain waves and the relay station’s bursts. That timing is thought to help pass the memory on.",
        "why_it_matters": "The precision of this coupling (ripples nested in spindles nested in slow-oscillation up-states) predicts overnight retention in some studies.",
        "evidence_or_method": "Slow oscillation-spindle-ripple coupling literature (Staresina et al., 2015, Nature Neuroscience).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: human coupling evidence (Staresina et al., 2015), but no elapsed time."
      },
      {
        "region_ids": [
          "dlpfc",
          "ppc"
        ],
        "approx_ms": 8000,
        "what_happens": "Across repeated replay the trace spreads into neocortical networks and leans less on the hippocampus.",
        "plain": "After many replays the memory is probably spread across the outer brain and leans less on the memory hub.",
        "why_it_matters": "This 'systems consolidation' explains why old memories can survive hippocampal damage (as in H.M.), while very recent memories cannot.",
        "evidence_or_method": "Systems consolidation theory and temporally graded retrograde amnesia in hippocampal amnesia patients (Squire & Alvarez, 1995); whether cortex ever becomes fully hippocampus-independent remains debated (multiple trace theory offers a competing account).",
        "evidence_tier": "estimated",
        "tier_reason": "Schematic: systems consolidation runs over nights and years, not milliseconds."
      }
    ],
    "accuracy_caveats": "All values here are SCHEMATIC order and spacing, not elapsed time: consolidation runs across whole nights and further nights. REM's specific causal role is still debated and deliberately left out, and systems consolidation competes with multiple trace theory.",
    "caveat_plain": "This happens over many nights; the steps show order only. Whether memories ever stop needing the memory hub, and what dreaming adds, is still debated."
  }
];
