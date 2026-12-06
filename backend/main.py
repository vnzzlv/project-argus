"""
PROJECT ARGUS
Backend Principal (Groq + Edge TTS)
"""

import httpx
import json
import os
import edge_tts
from groq import Groq
from pydantic import BaseModel
from fastapi import FastAPI, Query, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from datetime import datetime, timezone
from collectors.flights import fetch_flights
from collectors.satellites import fetch_satellites
from collectors.earthquakes import fetch_earthquakes
from collectors.flight_enricher import enrich_flights

app = FastAPI(title="PROJECT ARGUS API", version="0.1.0")

# CORS TOTALMENTE LIBERADO PARA O TCC
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], 
    allow_credentials=False, 
    allow_methods=["*"], 
    allow_headers=["*"],
)

# ============ CONFIGURAÇÃO DO CÉREBRO (GROQ) ============
GROQ_API_KEY = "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" 
client = Groq(api_key=GROQ_API_KEY)

VISION_PERSONA = """
Você é o VISION, sistema de IA do ARGUS. Seu criador é Acxell Viana. Trate-o por "senhor".
Seja elegante e conciso, estilo Jarvis.
Você DEVE retornar sua resposta EXATAMENTE como um objeto JSON válido.
O JSON deve ter duas chaves: "resposta" (o que falar em português) e "acao" (comando para o mapa).
Ações válidas para "acao": "FILTRAR_GOL", "FILTRAR_LATAM", "FILTRAR_AZU", "MOSTRAR_AVIOES", "MOSTRAR_TERREMOTOS", "MOSTRAR_SATELITES", "NENHUMA".
Exemplo: {"resposta": "Aqui estão os voos da GOL, senhor.", "acao": "FILTRAR_GOL"}
"""

# ============ PLANO B: DADOS DE FALLBACK ============
_FALLBACK_FLIGHTS = [
    {"icao24": "a1b2c3", "callsign": "GLO1295", "latitude": -23.5505, "longitude": -46.6333, "altitude_m": 11000, "velocidade_ms": 250, "heading": 45, "companhia_aerea": {"nome": "GOL", "icao": "GLO"}},
    {"icao24": "d4e5f6", "callsign": "TAM3320", "latitude": -22.9068, "longitude": -43.1729, "altitude_m": 10500, "velocidade_ms": 240, "heading": 120, "companhia_aerea": {"nome": "LATAM", "icao": "TAM"}},
    {"icao24": "g7h8i9", "callsign": "AZU4560", "latitude": -19.9167, "longitude": -43.9345, "altitude_m": 9000, "velocidade_ms": 220, "heading": 300, "companhia_aerea": {"nome": "Azul", "icao": "AZU"}},
    {"icao24": "j1k2l3", "callsign": "AAL100", "latitude": 40.7128, "longitude": -74.0060, "altitude_m": 12000, "velocidade_ms": 260, "heading": 90, "companhia_aerea": {"nome": "American Airlines", "icao": "AAL"}},
    {"icao24": "m4n5o6", "callsign": "UAL200", "latitude": 34.0522, "longitude": -118.2437, "altitude_m": 11500, "velocidade_ms": 255, "heading": 180, "companhia_aerea": {"nome": "United", "icao": "UAL"}},
    {"icao24": "p7q8r9", "callsign": "DAL300", "latitude": 33.7490, "longitude": -84.3880, "altitude_m": 10000, "velocidade_ms": 245, "heading": 270, "companhia_aerea": {"nome": "Delta", "icao": "DAL"}},
    {"icao24": "s1t2u3", "callsign": "BAW400", "latitude": 51.5074, "longitude": -0.1278, "altitude_m": 11000, "velocidade_ms": 230, "heading": 45, "companhia_aerea": {"nome": "British Airways", "icao": "BAW"}},
    {"icao24": "v4w5x6", "callsign": "AFR500", "latitude": 48.8566, "longitude": 2.3522, "altitude_m": 10800, "velocidade_ms": 235, "heading": 150, "companhia_aerea": {"nome": "Air France", "icao": "AFR"}},
    {"icao24": "y7z8a9", "callsign": "DLH600", "latitude": 50.1109, "longitude": 8.6821, "altitude_m": 11200, "velocidade_ms": 240, "heading": 200, "companhia_aerea": {"nome": "Lufthansa", "icao": "DLH"}},
    {"icao24": "b1c2d3", "callsign": "UAE700", "latitude": 25.2048, "longitude": 55.2708, "altitude_m": 12000, "velocidade_ms": 265, "heading": 315, "companhia_aerea": {"nome": "Emirates", "icao": "UAE"}},
    {"icao24": "e4f5g6", "callsign": "QTR800", "latitude": 25.2854, "longitude": 51.5310, "altitude_m": 11500, "velocidade_ms": 250, "heading": 135, "companhia_aerea": {"nome": "Qatar Airways", "icao": "QTR"}},
    {"icao24": "h7i8j9", "callsign": "SIA900", "latitude": 1.3521, "longitude": 103.8198, "altitude_m": 11800, "velocidade_ms": 260, "heading": 60, "companhia_aerea": {"nome": "Singapore Airlines", "icao": "SIA"}},
    {"icao24": "k1l2m3", "callsign": "JAL1000", "latitude": 35.6762, "longitude": 139.6503, "altitude_m": 10500, "velocidade_ms": 245, "heading": 220, "companhia_aerea": {"nome": "Japan Airlines", "icao": "JAL"}},
    {"icao24": "n4o5p6", "callsign": "QFA1100", "latitude": -33.8688, "longitude": 151.2093, "altitude_m": 9500, "velocidade_ms": 230, "heading": 180, "companhia_aerea": {"nome": "Qantas", "icao": "QFA"}},
    {"icao24": "r7s8t9", "callsign": "ETH1200", "latitude": 8.9806, "longitude": 38.7578, "altitude_m": 11000, "velocidade_ms": 255, "heading": 90, "companhia_aerea": {"nome": "Ethiopian", "icao": "ETH"}},
    {"icao24": "u1v2w3", "callsign": "KLM1300", "latitude": 52.3676, "longitude": 4.9041, "altitude_m": 10200, "velocidade_ms": 240, "heading": 300, "companhia_aerea": {"nome": "KLM", "icao": "KLM"}},
    {"icao24": "x4y5z6", "callsign": "ANA1400", "latitude": 34.6937, "longitude": 135.5023, "altitude_m": 10800, "velocidade_ms": 250, "heading": 45, "companhia_aerea": {"nome": "ANA", "icao": "ANA"}},
    {"icao24": "a7b8c9", "callsign": "IBE1500", "latitude": 40.4168, "longitude": -3.7038, "altitude_m": 10600, "velocidade_ms": 245, "heading": 270, "companhia_aerea": {"nome": "Iberia", "icao": "IBE"}},
    {"icao24": "d1e2f3", "callsign": "TAP1600", "latitude": 38.7223, "longitude": -9.1393, "altitude_m": 10000, "velocidade_ms": 235, "heading": 180, "companhia_aerea": {"nome": "TAP", "icao": "TAP"}},
    {"icao24": "g4h5i6", "callsign": "SWR1700", "latitude": 47.3769, "longitude": 8.5417, "altitude_m": 10400, "velocidade_ms": 240, "heading": 90, "companhia_aerea": {"nome": "Swiss", "icao": "SWR"}}
]

_FALLBACK_SATELLITES = [
    {"nome": "ISS (ZARYA)", "norad_id": 25544, "latitude": -15.5, "longitude": -47.2, "altitude_km": 420.0},
    {"nome": "CSS (TIANHE)", "norad_id": 48274, "latitude": 25.2, "longitude": -50.1, "altitude_km": 390.0},
    {"nome": "HUBBLE", "norad_id": 20580, "latitude": 28.5, "longitude": -80.6, "altitude_km": 540.0},
    {"nome": "STARLINK-1007", "norad_id": 44713, "latitude": 45.1, "longitude": -120.5, "altitude_km": 550.0},
    {"nome": "STARLINK-1008", "norad_id": 44714, "latitude": -35.2, "longitude": 150.3, "altitude_km": 550.0},
    {"nome": "STARLINK-1012", "norad_id": 44716, "latitude": 10.0, "longitude": -10.0, "altitude_km": 550.0},
    {"nome": "GPS BIIR-2", "norad_id": 24876, "latitude": 55.0, "longitude": 10.0, "altitude_km": 20180.0},
    {"nome": "NOAA 19", "norad_id": 33591, "latitude": -20.0, "longitude": 80.0, "altitude_km": 850.0},
    {"nome": "TERRA", "norad_id": 25994, "latitude": 15.0, "longitude": 45.0, "altitude_km": 705.0},
    {"nome": "AQUA", "norad_id": 27424, "latitude": -30.0, "longitude": -60.0, "altitude_km": 705.0}
]

class VisionRequest(BaseModel):
    pergunta: str
    contexto: str = ""

class SpeakRequest(BaseModel):
    texto: str

@app.get("/")
def root(): return {"projeto": "PROJECT ARGUS", "status": "online"}

@app.get("/flights")
async def flights(limit: int = Query(100), brazil: bool = Query(False)):
    bbox = {"lamin": -35.0, "lomin": -75.0, "lamax": 6.0, "lomax": -34.0} if brazil else None
    try:
        dados = await fetch_flights(limit=limit, bbox=bbox)
        try: dados["voos"] = await enrich_flights(dados.get("voos", []), max_enriquecer=80)
        except: pass
        return dados
    except Exception as e:
        print(f"Aviso: OpenSky bloqueou. Usando Plano B. Erro: {e}")
        return {"voos": _FALLBACK_FLIGHTS[:limit]}

@app.get("/satellites")
async def satellites(grupo: str = Query("estacoes"), limit: int = Query(50)):
    try:
        return await fetch_satellites(grupo=grupo, limit=limit)
    except Exception as e:
        print(f"Aviso: Celestrak falhou. Usando Plano B. Erro: {e}")
        return {"satelites": _FALLBACK_SATELLITES[:limit]}

@app.get("/earthquakes")
async def earthquakes(periodo: str = Query("dia"), magnitude: str = Query("m25"), limit: int = Query(50)):
    return await fetch_earthquakes(periodo=periodo, magnitude=magnitude, limit=limit)

# ============ O CÉREBRO DO VISION (MODELO ATUALIZADO) ============
@app.post("/vision/ask")
async def vision_ask(req: VisionRequest):
    try:
        prompt = f"Contexto: {req.contexto}\n\nPergunta: {req.pergunta}"
        
        chat_completion = client.chat.completions.create(
            messages=[
                {"role": "system", "content": VISION_PERSONA},
                {"role": "user", "content": prompt}
            ],
            model="openai/gpt-oss-120b",
            temperature=0.5,
            response_format={"type": "json_object"} 
        )
        
        texto_resposta = chat_completion.choices[0].message.content
        return json.loads(texto_resposta)

    except Exception as e:
        print(f"ERRO NO GROQ: {e}")
        return {"resposta": "Meus sistemas neurais estão sobrecarregados, senhor.", "acao": "NENHUMA"}

# ============ A VOZ DO VISION (EDGE TTS) ============
@app.post("/vision/speak")
async def vision_speak(req: SpeakRequest):
    try:
        voice = "pt-BR-AntonioNeural"
        output_file = "vision_voice.mp3"
        
        communicate = edge_tts.Communicate(req.texto, voice)
        await communicate.save(output_file)
        
        return FileResponse(output_file, media_type="audio/mpeg")
    except Exception as e:
        print(f"ERRO NO TTS: {e}")
        raise HTTPException(status_code=500, detail="Erro ao gerar voz")