from typing import Dict, List


DRILLS: List[Dict[str, str]] = [
    {
        "id": "th-think",
        "focus": "th_voiceless",
        "focusLabel": "TH sem voz",
        "title": "Think",
        "text": "I think so.",
        "translation": "Eu acho que sim.",
        "tip": "Coloque a língua entre os dentes e deixe o ar passar: /θ/.",
    },
    {
        "id": "th-this",
        "focus": "th_voiced",
        "focusLabel": "TH com voz",
        "title": "This",
        "text": "This is the house.",
        "translation": "Esta é a casa.",
        "tip": "Língua entre os dentes com vibração da garganta: /ð/.",
    },
    {
        "id": "epenthetic-dog",
        "focus": "epenthetic_vowel",
        "focusLabel": "Sem vogal extra",
        "title": "Good dog",
        "text": "Good dog.",
        "translation": "Bom cachorro.",
        "tip": "Termine em consoante, sem acrescentar um “-i” no fim.",
    },
    {
        "id": "epenthetic-speak",
        "focus": "epenthetic_vowel",
        "focusLabel": "Sem vogal extra",
        "title": "Speak English",
        "text": "I speak English well.",
        "translation": "Eu falo inglês bem.",
        "tip": "Emende o /k/ de “speak” direto no som seguinte, sem vogal extra.",
    },
    {
        "id": "ed-worked",
        "focus": "ed_ending",
        "focusLabel": "Final -ed",
        "title": "Worked",
        "text": "I worked all day.",
        "translation": "Eu trabalhei o dia todo.",
        "tip": "Depois de som sem voz, o -ed soa /t/: “worked” → /wɜːkt/.",
    },
    {
        "id": "ed-played",
        "focus": "ed_ending",
        "focusLabel": "Final -ed",
        "title": "Played",
        "text": "She played the game.",
        "translation": "Ela jogou o jogo.",
        "tip": "Depois de som com voz, o -ed soa /d/: “played” → /pleɪd/.",
    },
    {
        "id": "ship-cheap",
        "focus": "ship_sheep",
        "focusLabel": "ship x sheep",
        "title": "Ship and cheap",
        "text": "The ship is cheap.",
        "translation": "O navio é barato.",
        "tip": "“ship” tem /ɪ/ curto; “cheap” tem /iː/ longo.",
    },
    {
        "id": "h-house",
        "focus": "h_initial",
        "focusLabel": "H inicial",
        "title": "House",
        "text": "The house is huge.",
        "translation": "A casa é enorme.",
        "tip": "Aspire o h inicial, como um sopro antes da vogal.",
    },
    {
        "id": "r-car",
        "focus": "final_r",
        "focusLabel": "R final",
        "title": "Car",
        "text": "My car is far.",
        "translation": "Meu carro está longe.",
        "tip": "O r final é /ɹ/, com a língua perto do céu da boca, sem tocar.",
    },
    {
        "id": "general-weather",
        "focus": "general",
        "focusLabel": "Geral",
        "title": "Weather",
        "text": "The weather is better today.",
        "translation": "O tempo está melhor hoje.",
        "tip": "Frase geral para revisar TH, R e o final -er.",
    },
]


def drill_groups() -> List[Dict[str, object]]:
    grouped: Dict[str, Dict[str, object]] = {}
    for drill in DRILLS:
        focus = drill["focus"]
        if focus not in grouped:
            grouped[focus] = {
                "focus": focus,
                "label": drill["focusLabel"],
                "tip": drill["tip"],
                "drills": [],
            }
        grouped[focus]["drills"].append(drill)
    return list(grouped.values())
