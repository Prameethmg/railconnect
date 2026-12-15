export const parcelText = {
  en: {
    menu: "Would you like to send a parcel or track one?", book: "Send a Parcel", track: "Track My Parcel", open: "Open parcel booking",
    link: "Use this private link to book your parcel on RailConnect. It expires in 15 minutes.",
    prompt: "What is your parcel ID? Paste the full PCL- code from your confirmation, or type menu to go back.", invalid: "Please paste PCL- followed by all 24 characters, or type menu to go back.",
    missing: "No paid parcel with that ID was found for this WhatsApp number.",
    unavailable: "The parcel service is temporarily unavailable. Please try again.",
    paid: "Parcel booked · Simulated payment confirmed", id: "Parcel ID", receipt: "Receipt ID", amount: "Amount",
    status: "Current status", demo: "Demo receipt · No money collected or parcel transported.",
  },
  hi: {
    menu: "पार्सल भेजना है या ट्रैक करना है?", book: "पार्सल भेजें", track: "पार्सल ट्रैक करें", open: "पार्सल बुक करें",
    link: "RailConnect पर बुकिंग के लिए यह निजी लिंक खोलें। यह 15 मिनट में समाप्त होगा।",
    prompt: "PCL- से शुरू होने वाली पार्सल बुकिंग आईडी दर्ज करें। वापस जाने के लिए मेनू लिखें।", invalid: "PCL- से शुरू होने वाली मान्य पार्सल आईडी दर्ज करें।",
    missing: "इस WhatsApp नंबर के लिए इस आईडी वाला भुगतान किया गया पार्सल नहीं मिला।",
    unavailable: "पार्सल सेवा अभी उपलब्ध नहीं है। फिर से कोशिश करें।",
    paid: "पार्सल बुक हुआ · नकली भुगतान की पुष्टि", id: "पार्सल आईडी", receipt: "रसीद आईडी", amount: "राशि",
    status: "वर्तमान स्थिति", demo: "डेमो रसीद · कोई पैसा नहीं लिया गया और कोई पार्सल नहीं भेजा गया।",
  },
  kn: {
    menu: "ಪಾರ್ಸೆಲ್ ಕಳುಹಿಸಬೇಕೇ ಅಥವಾ ಸ್ಥಿತಿ ನೋಡಬೇಕೇ?", book: "ಪಾರ್ಸೆಲ್ ಕಳುಹಿಸಿ", track: "ಪಾರ್ಸೆಲ್ ಸ್ಥಿತಿ ನೋಡಿ", open: "ಪಾರ್ಸೆಲ್ ಬುಕ್ ಮಾಡಿ",
    link: "RailConnect ನಲ್ಲಿ ಬುಕ್ ಮಾಡಲು ಈ ಖಾಸಗಿ ಲಿಂಕ್ ತೆರೆಯಿರಿ. ಇದು 15 ನಿಮಿಷಗಳಲ್ಲಿ ಮುಕ್ತಾಯವಾಗುತ್ತದೆ.",
    prompt: "PCL- ಇಂದ ಪ್ರಾರಂಭವಾಗುವ ಪಾರ್ಸೆಲ್ ಬುಕಿಂಗ್ ಐಡಿ ನಮೂದಿಸಿ. ಹಿಂದಿರುಗಲು ಮೆನು ಎಂದು ಬರೆಯಿರಿ.", invalid: "PCL- ಇಂದ ಪ್ರಾರಂಭವಾಗುವ ಮಾನ್ಯ ಐಡಿ ನಮೂದಿಸಿ.",
    missing: "ಈ WhatsApp ಸಂಖ್ಯೆಗೆ ಆ ಐಡಿಯ ಪಾವತಿಸಿದ ಪಾರ್ಸೆಲ್ ಸಿಗಲಿಲ್ಲ.",
    unavailable: "ಪಾರ್ಸೆಲ್ ಸೇವೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    paid: "ಪಾರ್ಸೆಲ್ ಬುಕ್ ಆಗಿದೆ · ಅಣಕು ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ", id: "ಪಾರ್ಸೆಲ್ ಐಡಿ", receipt: "ರಸೀದಿ ಐಡಿ", amount: "ಮೊತ್ತ",
    status: "ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ", demo: "ಡೆಮೊ ರಸೀದಿ · ಹಣ ಪಡೆದಿಲ್ಲ ಮತ್ತು ಪಾರ್ಸೆಲ್ ಸಾಗಿಸಿಲ್ಲ.",
  },
} as const;

export const parcelStages = {
  confirmed: ["Booking confirmed", "बुकिंग की पुष्टि हुई", "ಬುಕಿಂಗ್ ದೃಢಪಟ್ಟಿದೆ"],
  "pickup-scheduled": ["Pickup scheduled", "पिकअप निर्धारित है", "ಸಂಗ್ರಹದ ಸಮಯ ನಿಗದಿಯಾಗಿದೆ"],
  "picked-up": ["Parcel picked up", "पार्सल ले लिया गया", "ಪಾರ್ಸೆಲ್ ಪಡೆಯಲಾಗಿದೆ"],
  "at-origin": ["Received at origin station", "प्रस्थान स्टेशन पर प्राप्त हुआ", "ಹೊರಡುವ ನಿಲ್ದಾಣದಲ್ಲಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ"],
  accepted: ["Verified and accepted", "जाँच और स्वीकृति हुई", "ಪರಿಶೀಲಿಸಿ ಒಪ್ಪಲಾಗಿದೆ"],
  dispatched: ["Dispatched by rail", "रेल से भेजा गया", "ರೈಲಿನ ಮೂಲಕ ಕಳುಹಿಸಲಾಗಿದೆ"],
  "at-destination": ["Arrived at destination station", "गंतव्य स्टेशन पहुँचा", "ಗಮ್ಯ ನಿಲ್ದಾಣ ತಲುಪಿದೆ"],
  "out-for-delivery": ["Out for delivery", "डिलीवरी के लिए निकला", "ವಿತರಣೆಗೆ ಹೊರಟಿದೆ"],
  delivered: ["Delivered", "डिलीवरी हो गई", "ವಿತರಿಸಲಾಗಿದೆ"],
  "ready-for-collection": ["Ready for collection", "लेने के लिए तैयार है", "ಪಡೆಯಲು ಸಿದ್ಧವಾಗಿದೆ"],
  collected: ["Collected", "प्राप्तकर्ता ने ले लिया", "ಸ್ವೀಕರಿಸುವವರು ಪಡೆದುಕೊಂಡಿದ್ದಾರೆ"],
} as const;
