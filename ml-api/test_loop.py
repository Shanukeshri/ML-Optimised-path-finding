import time
t0 = time.time()
n = 150000
l = []
for i in range(n):
    l.append([0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
print(time.time() - t0)
