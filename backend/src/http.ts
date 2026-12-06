import { copyObjects, listProject } from "./minio.js"
import { type Express, type Request, type Response} from "express"
import Cors from "cors"
import { logger } from "./logger.js"

const log = logger.child({ module: "http" });

export const httpInit= ( app:Express)=>{

   app.use(Cors())

app.get("/file",async(req:Request,res:Response)=>{
   const name =req.query.name
   const response= await listProject(`temp/code/${name}`,`./temp/code/${name}`)
   const data:any=response?.map((e)=>{
      return e.Key
    })
   res.status(200).json({
    data
   })
})
app.post("/create",async(req:Request,res:Response)=>{
   const {language,name}=req.body

   if (!language||!name) {
      return res.status(300).json({
         message:"Somthing Went Wrong"
      })
   }
  try {
    const response= await copyObjects(`temp/language/${language}/`,`temp/code/${name}/`)
     const file= await listProject(`temp/code/${name}`,`./temp/code/${name}`)
   const data:any=response?.map((e)=>{
      return e.Key
    })
    res.status(201).json({
       data:data
    })
    log.info(
      { requestId: res.locals.requestId, language },
      "Project created",
    );
  } catch (error) {
   log.error(
      { err: error, requestId: res.locals.requestId, operation: "create-project" },
      "Project creation failed",
    );
   res.status(500).json({
       data:"Failed to create project"
    })
  }
})

app.get("/generate",(req,res)=>{
try {
      
      res.status(200).json({
      message:"ok"
     })
} catch (error) {
   return error
}
})

}