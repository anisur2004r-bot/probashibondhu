import { MOCK_CHAT_OPENERS, MOCK_CHAT_REPLIES } from '../data/mockData';
import { Member } from '../types';

// Clearly separated mock chat engine for frontend demonstration.
// Replace with real-time WebSocket / Firestore signaling when connecting a backend.

export const chatService = {
  pickRandomPartner(members: Member[], excludeId?: string, currentUserId?: string): Member | null {
    const eligible = members.filter(
      (m) =>
        m.accountStatus === 'active' &&
        m.isOnlineForChat &&
        m.verificationStatus === 'verified' &&
        m.id !== currentUserId
    );
    if (eligible.length === 0) return null;
    if (eligible.length === 1) return eligible[0];

    const pool = excludeId ? eligible.filter((m) => m.id !== excludeId) : eligible;
    const candidates = pool.length > 0 ? pool : eligible;
    return candidates[Math.floor(Math.random() * candidates.length)];
  },

  getOpeningMessage(member: Member): string {
    const specific = MOCK_CHAT_OPENERS[member.id];
    const pool = specific && specific.length > 0 ? specific : MOCK_CHAT_OPENERS.default;
    return pool[Math.floor(Math.random() * pool.length)];
  },

  generateDemoReply(partner: Member, userMessage: string, turnIndex: number): string {
    const lower = userMessage.toLowerCase();

    if (lower.includes('where') || lower.includes('city') || lower.includes('country')) {
      return `I am currently in ${partner.city}, ${partner.country}. My home district in Bangladesh is ${partner.homeDistrict}. How about you?`;
    }
    if (lower.includes('district') || lower.includes('home') || lower.includes('bangladesh')) {
      return `My family is from ${partner.homeDistrict}! Whenever I talk to someone from back home it immediately brightens my day.`;
    }
    if (lower.includes('food') || lower.includes('tea') || lower.includes('cha') || lower.includes('biryani')) {
      return `Nothing beats real deshi cha and homemade cooking! There are a couple of cozy spots around ${partner.city}, though nothing quite matches home.`;
    }
    if (lower.includes('hello') || lower.includes('hi') || lower.includes('salam') || lower.includes('hey')) {
      return `Assalamu Alaikum! Very nice to meet you. I am joining from ${partner.city} today — what brings you on ProbashiBondhu?`;
    }
    if (lower.includes('bye') || lower.includes('take care') || lower.includes('thanks')) {
      return `Thank you for the pleasant chat! Take care in your corner of the world, and click Next anytime you want to meet someone else.`;
    }

    return MOCK_CHAT_REPLIES[turnIndex % MOCK_CHAT_REPLIES.length];
  },
};
