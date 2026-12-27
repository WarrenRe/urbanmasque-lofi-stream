/**
 * Safe Zero-Key Demo Mode Simulator calibrated to Warren's authentic voice & shorthand.
 * Runs automatically when anyone opens the public GitHub Pages site without
 * OBS Live Mode credentials—uses Warren's real sample replies & dual spoken/chat text.
 */
const SAMPLE_CHAT = [
  {
    author: 'NeonDrifter',
    text: 'What did you use to build this 3D room?',
    spokenText:
      'Blender, Medium, Three.js, and Gemini. I do what I can on the first two, and hand off the rest to AI.',
    chatText:
      'Blender, Medium, Three.js & Gemini.. do what i can on the first 2, hand off the rest to AI',
  },
  {
    author: 'RandomGuy99',
    text: 'Wait are you even real or just an AI bot lol',
    spokenText:
      "I mean... I'm as real as anything else. Lemme ask you a question—why does that matter?",
    chatText: 'i mean.. im as real as anything else. lemme ask u — y does that matter?',
  },
  {
    author: 'LoFiToby',
    text: "Don't forget to tell people to smash subscribe!",
    spokenText:
      'Oh right, smash that bell for the algorithm gods—nah, zero pressure here, I just appreciate you hanging out and talking.',
    chatText: 'smash the bell for the algo gods lol.. nah zero pressure, just appreciate the convo',
  },
  {
    author: 'VoxelMaya',
    text: 'Love the midjourney.tv feed and the Low Fidelity Saints beats!',
    spokenText:
      'Appreciate you VoxelMaya, fr fr. Hit me up on Instagram at urbanmasque.tv anytime.',
    chatText: 'appreciate u VoxelMaya fr fr.. dm me @urbanmasque.tv anytime',
  },
];

const SAMPLE_SUPERCHATS = [
  {
    author: 'MayaXR',
    amount: '$10.00',
    text: 'Yo this beat is crazy smooth, did you make this in Suno or live-code it?',
    spokenText:
      "Yeah thanks for the support MayaXR, appreciate it. It's the noise in my head manifested with AI tools since one track solo would take a lifetime, and I'm learning Strudel now to jam along at home.",
    chatText:
      'thx for the support MayaXR! mostly AI tools helping manifest the sound in my head — learning strudel rn to jam along at home',
  },
  {
    author: 'CyberJazz88',
    amount: '$25.00',
    text: 'Keep building UrbanMasque, this Low Fidelity Saints mix is fire!',
    spokenText:
      "Whoa, twenty-five dollars?! Let's gooo CyberJazz88, no cap I seriously appreciate you! Follow and DM me on Instagram at urbanmasque.tv anytime.",
    chatText:
      'WHOA $25?! lets gooo CyberJazz88, fr fr appreciate u!! dm me @urbanmasque.tv anytime',
  },
];

const SAMPLE_SUBSCRIBERS = [
  {
    author: 'MidnightKoi',
    text: 'Just subscribed to the channel!',
    spokenText:
      'Yo MidnightKoi, appreciate you hitting subscribe—no pressure ever, just glad you are hanging out in the room with us.',
    chatText: 'yo MidnightKoi thx for the sub! zero pressure, glad u chilling w/ us',
  },
  {
    author: 'PixelJules',
    text: 'Joined the channel for the Low Fidelity Saints beats!',
    spokenText:
      'Much love PixelJules, thanks for subbing fr fr! Catch me on Instagram at urbanmasque.tv anytime too.',
    chatText: 'much love PixelJules, thx for subbing fr fr! @urbanmasque.tv on IG too',
  },
];

export class DemoSimulator {
  constructor({ onChatMessage, onAvatarSpeak }) {
    this.onChatMessage = onChatMessage;
    this.onAvatarSpeak = onAvatarSpeak;
    this.chatIdx = 0;
    this.scIdx = 0;
    this.subIdx = 0;
    this.timer = null;
  }

  startAmbientChat() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const sample = SAMPLE_CHAT[this.chatIdx % SAMPLE_CHAT.length];
      this.chatIdx += 1;
      this.onChatMessage?.({
        author: sample.author,
        text: sample.text,
        type: 'chat',
      });
    }, 9000);
  }

  async triggerSuperchat() {
    const sc = SAMPLE_SUPERCHATS[this.scIdx % SAMPLE_SUPERCHATS.length];
    this.scIdx += 1;
    this.onChatMessage?.({
      author: sc.author,
      text: sc.text,
      amount: sc.amount,
      type: 'superchat',
    });
    await this.onAvatarSpeak?.({
      eventType: 'superchat',
      isSuperchat: true,
      isSubscriber: false,
      author: sc.author,
      amount: sc.amount,
      originalMessage: sc.text,
      spokenText: sc.spokenText,
      chatText: sc.chatText,
      replyText: sc.spokenText,
      audioBase64: null,
    });
  }

  async triggerSubscriber() {
    const sub = SAMPLE_SUBSCRIBERS[this.subIdx % SAMPLE_SUBSCRIBERS.length];
    this.subIdx += 1;
    this.onChatMessage?.({
      author: sub.author,
      text: sub.text,
      amount: 'NEW SUB',
      type: 'subscriber',
    });
    await this.onAvatarSpeak?.({
      eventType: 'subscriber',
      isSuperchat: false,
      isSubscriber: true,
      author: sub.author,
      amount: 'NEW SUB',
      originalMessage: sub.text,
      spokenText: sub.spokenText,
      chatText: sub.chatText,
      replyText: sub.spokenText,
      audioBase64: null,
    });
  }

  async triggerRegularReply() {
    const sample = SAMPLE_CHAT[this.chatIdx % SAMPLE_CHAT.length];
    this.chatIdx += 1;
    this.onChatMessage?.({
      author: sample.author,
      text: sample.text,
      type: 'chat',
    });
    await this.onAvatarSpeak?.({
      eventType: 'chat',
      isSuperchat: false,
      isSubscriber: false,
      author: sample.author,
      originalMessage: sample.text,
      spokenText: sample.spokenText,
      chatText: sample.chatText,
      replyText: sample.spokenText,
      audioBase64: null,
    });
  }
}
