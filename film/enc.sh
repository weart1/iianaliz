cd "$(dirname "$0")"; f=$1; O=../public/landing/film; S=.
ffmpeg -y -loglevel error -framerate 60 -i $S/fr-$f/%05d.jpg -i $S/snd.wav -af "volume=-1.5dB" -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset medium -crf $2 -maxrate $3 -bufsize 12M -profile:v high -g 120 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -c:a aac -b:a 160k -ac 2 -shortest -movflags +faststart $O/$f.mp4
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,level,duration -show_entries format=size,bit_rate -of compact $O/$f.mp4
