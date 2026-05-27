import asyncio
import websockets
import json

position = [0, 0, 0]
velocity = [0, 0, 0]

last_time = None

async def handler(websocket):

    global last_time

    async for message in websocket:

        data = json.loads(message)

        accel = data["accel"]

        ax = accel.get("x", 0) or 0
        ay = accel.get("y", 0) or 0
        az = accel.get("z", 0) or 0

        current = asyncio.get_event_loop().time()

        if last_time is None:
            last_time = current
            continue

        dt = current - last_time
        last_time = current

        velocity[0] += ax * dt
        velocity[1] += ay * dt
        velocity[2] += az * dt

        position[0] += velocity[0] * dt
        position[1] += velocity[1] * dt
        position[2] += velocity[2] * dt

        print("POSITION:", position)

async def main():

    async with websockets.serve(handler, "0.0.0.0", 8765):

        print("Server running on port 8765")

        await asyncio.Future()

asyncio.run(main())