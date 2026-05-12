import math

def calculate_bearing(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(math.radians, [lat1, lon1, lat2, lon2])
    dlon = lon2 - lon1
    x = math.sin(dlon) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - (math.sin(lat1) * math.cos(lat2) * math.cos(dlon))
    initial_bearing = math.atan2(x, y)
    compass_bearing = (math.degrees(initial_bearing) + 360) % 360
    return compass_bearing

def get_turn_info(u_lat, u_lon, v_lat, v_lon, w_lat, w_lon):
    if u_lat is None:
        return 0.0, 0, 0.0
    b1 = calculate_bearing(u_lat, u_lon, v_lat, v_lon)
    b2 = calculate_bearing(v_lat, v_lon, w_lat, w_lon)
    diff = (b2 - b1) % 360
    if diff > 180: diff -= 360
    
    if -30 <= diff <= 30:
        turn_type, penalty = 0, 0.0 # Straight
    elif -75 <= diff < -30:
        turn_type, penalty = 1, 1.0 # Slight Left
    elif -160 <= diff < -75:
        turn_type, penalty = 2, 2.0 # Hard Left
    elif 30 < diff <= 75:
        turn_type, penalty = 3, 5.0 # Slight Right
    elif 75 < diff <= 160:
        turn_type, penalty = 4, 8.0 # Hard Right
    else:
        turn_type, penalty = 5, 20.0 # U-turn
        
    return diff, turn_type, penalty

print(get_turn_info(0, 0, 0, 1, 1, 1)) # Expected: 90 -> Left turn! Wait, (0,0) to (0,1) is East (90 deg). (0,1) to (1,1) is North (0 deg). diff = 0 - 90 = -90 (Hard Left).
